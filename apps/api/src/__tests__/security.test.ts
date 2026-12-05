import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it } from 'vitest';
import { isSafeAvatarUrl } from '@mystery-claus/shared/constants';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import {
  getAllowedOrigins,
  normalizeOrigin,
  registerCsrfProtection,
  registerRateLimiter,
  registerSecurityHeaders,
} from '../lib/security.js';
import {
  JWT_AUDIENCE,
  JWT_ISSUER,
  SESSION_COOKIE_NAME,
  isTokenVersionValid,
  signSessionToken,
  verifySessionToken,
} from '../modules/auth/auth.utils.js';
import { buildApp } from '../server.js';

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

function attachAppErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
    }
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unexpected server error',
      },
    });
  });
}

describe('normalizeOrigin', () => {
  it('trims whitespace and strips trailing slashes', () => {
    expect(normalizeOrigin('https://mysteryclaus.app/')).toBe('https://mysteryclaus.app');
    expect(normalizeOrigin('  https://mysteryclaus.app///  ')).toBe('https://mysteryclaus.app');
    expect(normalizeOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(normalizeOrigin('   ')).toBe('');
  });
});

describe('registerSecurityHeaders', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('sets baseline security headers on API routes and CSP sandbox + CORP on /uploads/*', async () => {
    app = Fastify({ logger: false });
    registerSecurityHeaders(app);

    app.get('/api/ping', async () => ({ ok: true }));
    app.get('/uploads/avatars/santa.jpg', async () => 'image-bytes');
    await app.ready();

    const apiRes = await app.inject({ method: 'GET', url: '/api/ping' });
    expect(apiRes.statusCode).toBe(200);
    expect(apiRes.headers['x-content-type-options']).toBe('nosniff');
    expect(apiRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(apiRes.headers['permissions-policy']).toBe(
      'camera=(), microphone=(), geolocation=()',
    );
    expect(apiRes.headers['content-security-policy']).toBeUndefined();
    expect(apiRes.headers['cross-origin-resource-policy']).toBeUndefined();

    const uploadRes = await app.inject({
      method: 'GET',
      url: '/uploads/avatars/santa.jpg?v=1',
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(uploadRes.headers['x-content-type-options']).toBe('nosniff');
    expect(uploadRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(uploadRes.headers['permissions-policy']).toBe(
      'camera=(), microphone=(), geolocation=()',
    );
    expect(uploadRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(uploadRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
  });
});

describe('registerRateLimiter', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('enforces limits, emits X-RateLimit-* headers, returns 429 RATE_LIMITED + Retry-After, and skips /api/live', async () => {
    app = Fastify({ logger: false });
    attachAppErrorHandler(app);
    registerRateLimiter(app, { enabled: true });

    app.post('/api/auth/login', async () => ({ ok: true }));
    app.get('/api/live', async () => ({ ok: true, status: 'alive' }));
    await app.ready();

    // authMutation bucket has max = 20
    const firstRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {},
    });
    expect(firstRes.statusCode).toBe(200);
    expect(firstRes.headers['x-ratelimit-limit']).toBe('20');
    expect(firstRes.headers['x-ratelimit-remaining']).toBe('19');

    for (let i = 1; i < 20; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {},
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-ratelimit-remaining']).toBe(String(19 - i));
    }

    const blockedRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {},
    });
    expect(blockedRes.statusCode).toBe(429);
    expect(blockedRes.headers['x-ratelimit-limit']).toBe('20');
    expect(blockedRes.headers['x-ratelimit-remaining']).toBe('0');
    const retryAfter = Number(blockedRes.headers['retry-after']);
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(blockedRes.json<ErrorResponse>().error.code).toBe('RATE_LIMITED');

    // /api/live must be exempt from rate limiting
    const liveRes = await app.inject({ method: 'GET', url: '/api/live' });
    expect(liveRes.statusCode).toBe(200);
    expect(liveRes.headers['x-ratelimit-limit']).toBeUndefined();
    expect(liveRes.headers['x-ratelimit-remaining']).toBeUndefined();
  });

  it('exempts OPTIONS preflight, isolates GET /ai-wishlist/messages from AI bucket, and applies authMutation bucket to POST /api/auth/telegram/webapp', async () => {
    app = Fastify({ logger: false });
    attachAppErrorHandler(app);
    registerRateLimiter(app, { enabled: true });

    app.options('/api/auth/telegram/webapp', async (_req, reply) => reply.status(204).send());
    app.post('/api/auth/telegram/webapp', async () => ({ ok: true }));
    app.get('/api/groups/g1/ai-wishlist/messages', async () => ({ messages: [] }));
    app.post('/api/groups/g1/ai-wishlist/messages', async () => ({ ok: true }));
    await app.ready();

    // 1) OPTIONS preflight must never be rate-limited
    const optRes = await app.inject({
      method: 'OPTIONS',
      url: '/api/auth/telegram/webapp',
    });
    expect(optRes.statusCode).toBe(204);
    expect(optRes.headers['x-ratelimit-limit']).toBeUndefined();
    expect(optRes.headers['x-ratelimit-remaining']).toBeUndefined();

    // 2) GET /api/groups/g1/ai-wishlist/messages must NOT burn the 30-req AI quota
    for (let i = 0; i < 31; i++) {
      const getAiRes = await app.inject({
        method: 'GET',
        url: '/api/groups/g1/ai-wishlist/messages',
      });
      expect(getAiRes.statusCode).toBe(200);
      expect(getAiRes.headers['x-ratelimit-limit']).toBe('300');
    }

    // POST /api/groups/g1/ai-wishlist/messages still uses the 30-req AI bucket
    const postAiRes = await app.inject({
      method: 'POST',
      url: '/api/groups/g1/ai-wishlist/messages',
      payload: {},
    });
    expect(postAiRes.statusCode).toBe(200);
    expect(postAiRes.headers['x-ratelimit-limit']).toBe('30');
    expect(postAiRes.headers['x-ratelimit-remaining']).toBe('29');

    // 3) POST /api/auth/telegram/webapp hits the 20-req authMutation bucket
    for (let i = 0; i < 20; i++) {
      const webappRes = await app.inject({
        method: 'POST',
        url: '/api/auth/telegram/webapp',
        payload: {},
      });
      expect(webappRes.statusCode).toBe(200);
      expect(webappRes.headers['x-ratelimit-limit']).toBe('20');
      expect(webappRes.headers['x-ratelimit-remaining']).toBe(String(19 - i));
    }

    const blockedWebappRes = await app.inject({
      method: 'POST',
      url: '/api/auth/telegram/webapp',
      payload: {},
    });
    expect(blockedWebappRes.statusCode).toBe(429);
    expect(blockedWebappRes.headers['x-ratelimit-limit']).toBe('20');
    expect(blockedWebappRes.headers['x-ratelimit-remaining']).toBe('0');
    expect(blockedWebappRes.json<ErrorResponse>().error.code).toBe('RATE_LIMITED');
  });
});

describe('registerCsrfProtection', () => {
  let app: FastifyInstance | null = null;
  const originalNodeEnv = env.NODE_ENV;

  afterEach(async () => {
    env.NODE_ENV = originalNodeEnv;
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('blocks mismatched Origin on cookie-authenticated POST while allowing matching Origin and Bearer requests', async () => {
    app = Fastify({ logger: false });
    attachAppErrorHandler(app);
    await app.register(cookie);
    registerCsrfProtection(app);

    app.post('/api/test-mutation', async () => ({ ok: true }));
    app.get('/api/test-read', async () => ({ ok: true }));
    await app.ready();

    const allowedOrigin = getAllowedOrigins()[0] ?? 'http://localhost:5173';
    const sessionToken = signSessionToken('usr_csrf_test', 0);

    env.NODE_ENV = 'development';

    // Mismatched Origin with session cookie -> 403 CSRF_ORIGIN_MISMATCH
    const blockedRes = await app.inject({
      method: 'POST',
      url: '/api/test-mutation',
      headers: {
        origin: 'https://evil.attacker.example',
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      payload: {},
    });
    expect(blockedRes.statusCode).toBe(403);
    expect(blockedRes.json<ErrorResponse>().error.code).toBe('CSRF_ORIGIN_MISMATCH');

    // Matching Origin (including trailing slash normalization) -> 200
    const allowedRes = await app.inject({
      method: 'POST',
      url: '/api/test-mutation',
      headers: {
        origin: `${allowedOrigin}/`,
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      payload: {},
    });
    expect(allowedRes.statusCode).toBe(200);

    // Bearer-authenticated POST is allowed even with mismatched Origin
    const bearerRes = await app.inject({
      method: 'POST',
      url: '/api/test-mutation',
      headers: {
        origin: 'https://evil.attacker.example',
        authorization: `Bearer ${sessionToken}`,
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      payload: {},
    });
    expect(bearerRes.statusCode).toBe(200);

    // Safe GET requests with cookie are not blocked
    const safeGetRes = await app.inject({
      method: 'GET',
      url: '/api/test-read',
      headers: {
        origin: 'https://evil.attacker.example',
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
    });
    expect(safeGetRes.statusCode).toBe(200);

    // Production Referer fallback check when Origin is absent
    env.NODE_ENV = 'production';
    const badRefererRes = await app.inject({
      method: 'POST',
      url: '/api/test-mutation',
      headers: {
        referer: 'https://evil.attacker.example/phish',
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      payload: {},
    });
    expect(badRefererRes.statusCode).toBe(403);
    expect(badRefererRes.json<ErrorResponse>().error.code).toBe('CSRF_ORIGIN_MISMATCH');

    const goodRefererRes = await app.inject({
      method: 'POST',
      url: '/api/test-mutation',
      headers: {
        referer: `${allowedOrigin}/groups/g1`,
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      payload: {},
    });
    expect(goodRefererRes.statusCode).toBe(200);

    // Production blocks cookie-authenticated POST when both Origin and Referer are absent
    const missingBothRes = await app.inject({
      method: 'POST',
      url: '/api/test-mutation',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken}`,
      },
      payload: {},
    });
    expect(missingBothRes.statusCode).toBe(403);
    expect(missingBothRes.json<ErrorResponse>().error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });
});

describe('JWT pinning and tokenVersion validation', () => {
  it('pins HS256 algorithm, issuer, and audience on signed tokens', () => {
    const token = signSessionToken('usr_pinned', 4);
    const decodedComplete = jwt.decode(token, { complete: true });

    expect(decodedComplete).not.toBeNull();
    expect(decodedComplete?.header.alg).toBe('HS256');
    expect(typeof decodedComplete?.payload).toBe('object');

    const payload = decodedComplete?.payload as jwt.JwtPayload;
    expect(payload.iss).toBe(JWT_ISSUER);
    expect(payload.aud).toBe(JWT_AUDIENCE);
    expect(payload.sub).toBe('usr_pinned');
    expect(payload.tv).toBe(4);

    const verified = verifySessionToken(token);
    expect(verified).toEqual({ sub: 'usr_pinned', tv: 4 });
  });

  it('rejects JWTs with wrong issuer, wrong audience, or non-HS256 algorithm', () => {
    const wrongIssuer = jwt.sign({ sub: 'usr_1', tv: 0 }, env.JWT_SECRET, {
      algorithm: 'HS256',
      issuer: 'other-issuer',
      audience: JWT_AUDIENCE,
    });
    expect(() => verifySessionToken(wrongIssuer)).toThrow();

    const wrongAudience = jwt.sign({ sub: 'usr_1', tv: 0 }, env.JWT_SECRET, {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: 'other-audience',
    });
    expect(() => verifySessionToken(wrongAudience)).toThrow();

    const wrongAlg = jwt.sign({ sub: 'usr_1', tv: 0 }, env.JWT_SECRET, {
      algorithm: 'HS512',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    expect(() => verifySessionToken(wrongAlg)).toThrow();

    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
      'base64url',
    );
    const unsignedPayload = Buffer.from(
      JSON.stringify({ sub: 'usr_1', tv: 0, iss: JWT_ISSUER, aud: JWT_AUDIENCE }),
    ).toString('base64url');
    expect(() => verifySessionToken(`${unsignedHeader}.${unsignedPayload}.`)).toThrow();
  });

  it('validates tokenVersion (tv) matches and rejects stale tokens', () => {
    expect(isTokenVersionValid(0, { sub: 'usr_1', tv: 0 })).toBe(true);
    expect(isTokenVersionValid(0, { sub: 'usr_1' })).toBe(true);
    expect(isTokenVersionValid(3, { sub: 'usr_1', tv: 3 })).toBe(true);

    expect(isTokenVersionValid(1, { sub: 'usr_1', tv: 0 })).toBe(false);
    expect(isTokenVersionValid(1, { sub: 'usr_1' })).toBe(false);
    expect(isTokenVersionValid(2, { sub: 'usr_1', tv: 3 })).toBe(false);
  });
});

describe('isSafeAvatarUrl', () => {
  it('accepts safe emojis, local /uploads/ paths, and http(s) URLs', () => {
    expect(isSafeAvatarUrl('🎅')).toBe(true);
    expect(isSafeAvatarUrl('🦌')).toBe(true);
    expect(isSafeAvatarUrl('🐻‍❄️')).toBe(true);
    expect(isSafeAvatarUrl('/uploads/avatars/a.jpg')).toBe(true);
    expect(isSafeAvatarUrl('https://cdn.example.com/a.png')).toBe(true);
    expect(isSafeAvatarUrl('http://cdn.example.com/a.png')).toBe(true);
  });

  it('rejects XSS payloads, unsafe schemes, path traversal, protocol-relative URLs, and HTML tags', () => {
    expect(isSafeAvatarUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAvatarUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false);
    expect(isSafeAvatarUrl('/uploads/../etc/passwd')).toBe(false);
    expect(isSafeAvatarUrl('/uploads/avatars\\..\\secret.png')).toBe(false);
    expect(isSafeAvatarUrl('//evil.com/x')).toBe(false);
    expect(isSafeAvatarUrl('<script>')).toBe(false);
    expect(isSafeAvatarUrl('<img>')).toBe(false);
    expect(isSafeAvatarUrl('ftp://cdn.example.com/a.png')).toBe(false);
    expect(isSafeAvatarUrl('')).toBe(false);
    expect(isSafeAvatarUrl('   ')).toBe(false);
  });
});

describe('Server error handling and liveness probe', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('preserves Fastify built-in 400 error for malformed JSON body (never 500)', async () => {
    app = await buildApp();
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        'content-type': 'application/json',
      },
      payload: '{malformed-json',
    });

    expect(res.statusCode).toBe(400);
    const body = res.json<ErrorResponse>();
    expect(body.error.code).toBeTruthy();
    expect(body.error.code).not.toBe('INTERNAL_SERVER_ERROR');
  });

  it('GET /api/live returns 200 { ok: true, status: "alive" }', async () => {
    app = await buildApp();
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: '/api/live',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ ok: boolean; status: string; timestamp: string }>();
    expect(body.ok).toBe(true);
    expect(body.status).toBe('alive');
    expect(typeof body.timestamp).toBe('string');
  });
});
