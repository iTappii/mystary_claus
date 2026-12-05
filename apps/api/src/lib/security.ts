import type { FastifyInstance, FastifyRequest } from 'fastify';
import { env } from '../config/env.js';
import { AppError } from './errors.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../modules/auth/auth.utils.js';

export function normalizeOrigin(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function getAllowedOrigins(): string[] {
  const rawList = [
    ...env.APP_PUBLIC_URL.split(','),
    ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
    ...(env.API_PUBLIC_URL ? [env.API_PUBLIC_URL] : []),
  ];
  return Array.from(new Set(rawList.map(normalizeOrigin).filter(Boolean)));
}

function getPathname(rawUrl: string): string {
  const qIndex = rawUrl.indexOf('?');
  return qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);
}

function extractUserIdFromRequest(request: FastifyRequest): string | null {
  if (request.currentUser?.id) {
    return request.currentUser.id;
  }

  const authHeader = request.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
  const token = bearerToken || cookieToken;
  if (!token) return null;

  try {
    return verifySessionToken(token).sub;
  } catch {
    return null;
  }
}

interface RateLimitBucket {
  name: string;
  max: number;
  windowMs: number;
  keyBy: 'ip' | 'userOrIp';
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const MINUTE = 60_000;
const MAX_RATE_LIMIT_ENTRIES = 20_000;
const CLEANUP_INTERVAL_MS = 60_000;

const BUCKETS: Record<string, RateLimitBucket> = {
  authMutation: { name: 'auth-mutation', max: 20, windowMs: 15 * MINUTE, keyBy: 'ip' },
  telegramPoll: { name: 'telegram-poll', max: 120, windowMs: 5 * MINUTE, keyBy: 'ip' },
  joinGroup: { name: 'join-group', max: 20, windowMs: 15 * MINUTE, keyBy: 'ip' },
  ai: { name: 'ai', max: 30, windowMs: 15 * MINUTE, keyBy: 'userOrIp' },
  marketplaceParse: { name: 'marketplace-parse', max: 30, windowMs: 15 * MINUTE, keyBy: 'userOrIp' },
  chatAndThankYou: { name: 'chat-thankyou', max: 60, windowMs: 5 * MINUTE, keyBy: 'userOrIp' },
  globalApi: { name: 'api-global', max: 300, windowMs: 5 * MINUTE, keyBy: 'ip' },
};

const CHAT_SEND_REGEX = /^\/api\/groups\/[^/]+\/chat\/[^/]+$/;
const THANK_YOU_UPLOAD_REGEX = /^\/api\/groups\/[^/]+\/my-incoming\/thank-you$/;

function resolveBucket(method: string, pathname: string): RateLimitBucket | null {
  if (method === 'OPTIONS') {
    return null;
  }
  if (!pathname.startsWith('/api/')) {
    return null;
  }
  if (pathname === '/api/live' || pathname === '/api/health') {
    return null;
  }

  if (
    method === 'POST' &&
    (pathname === '/api/auth/login' ||
      pathname === '/api/auth/register' ||
      pathname === '/api/auth/telegram/start' ||
      pathname === '/api/auth/telegram/webapp')
  ) {
    return BUCKETS.authMutation;
  }

  if (pathname.startsWith('/api/auth/telegram/poll/')) {
    return BUCKETS.telegramPoll;
  }

  if (method === 'POST' && pathname === '/api/groups/join') {
    return BUCKETS.joinGroup;
  }

  if (
    method === 'POST' &&
    (pathname.endsWith('/ai-wishlist/messages') || pathname.endsWith('/ai-gift-ideas'))
  ) {
    return BUCKETS.ai;
  }

  if (method === 'POST' && pathname === '/api/marketplace/parse') {
    return BUCKETS.marketplaceParse;
  }

  if (
    method === 'POST' &&
    (CHAT_SEND_REGEX.test(pathname) || THANK_YOU_UPLOAD_REGEX.test(pathname))
  ) {
    return BUCKETS.chatAndThankYou;
  }

  return BUCKETS.globalApi;
}

export interface RateLimiterOptions {
  enabled?: boolean;
}

/**
 * Memory-bounded fixed-window rate limiter for API routes.
 * Skipped in NODE_ENV === 'test' unless explicitly enabled.
 */
export function registerRateLimiter(
  app: FastifyInstance,
  options: RateLimiterOptions = {},
): void {
  const enabled = options.enabled ?? env.NODE_ENV !== 'test';
  if (!enabled) return;

  const store = new Map<string, RateLimitEntry>();

  const evictExpired = (now: number) => {
    for (const [key, entry] of store) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
  };

  const cleanupTimer = setInterval(() => {
    evictExpired(Date.now());
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref();

  app.addHook('onClose', async () => {
    clearInterval(cleanupTimer);
    store.clear();
  });

  app.addHook('onRequest', async (request, reply) => {
    const pathname = getPathname(request.url);
    const bucket = resolveBucket(request.method, pathname);
    if (!bucket) return;

    const now = Date.now();
    const subject =
      bucket.keyBy === 'userOrIp'
        ? extractUserIdFromRequest(request) ?? `ip:${request.ip}`
        : `ip:${request.ip}`;
    const storeKey = `${bucket.name}:${subject}`;

    let entry = store.get(storeKey);
    if (!entry || entry.resetAt <= now) {
      if (store.size >= MAX_RATE_LIMIT_ENTRIES) {
        evictExpired(now);
        while (store.size >= MAX_RATE_LIMIT_ENTRIES) {
          const oldestKey = store.keys().next().value;
          if (oldestKey === undefined) break;
          store.delete(oldestKey);
        }
      }
      entry = { count: 0, resetAt: now + bucket.windowMs };
      store.set(storeKey, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, bucket.max - entry.count);
    reply.header('X-RateLimit-Limit', String(bucket.max));
    reply.header('X-RateLimit-Remaining', String(remaining));

    if (entry.count > bucket.max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      reply.header('Retry-After', String(retryAfterSec));
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests, please try again later');
    }
  });
}

/**
 * Sets baseline HTTP security headers across API responses and strict sandboxing for /uploads/*.
 */
export function registerSecurityHeaders(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    if (env.NODE_ENV === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const pathname = getPathname(request.url);
    if (pathname.startsWith('/uploads/') || pathname === '/uploads') {
      reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
      reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    }

    return payload;
  });
}

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Verifies Origin / Referer headers for cookie-authenticated mutating API requests.
 * Allows Bearer-authenticated API clients and skips in test environments.
 */
export function registerCsrfProtection(app: FastifyInstance): void {
  const allowedOrigins = new Set(getAllowedOrigins());

  app.addHook('onRequest', async (request) => {
    if (env.NODE_ENV === 'test') return;
    if (!MUTATING_METHODS.has(request.method)) return;

    const pathname = getPathname(request.url);
    if (!pathname.startsWith('/api/')) return;

    const authHeader = request.headers.authorization;
    const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');
    if (hasBearer) return;

    const hasCookieAuth = Boolean(request.cookies?.[SESSION_COOKIE_NAME]);
    if (!hasCookieAuth) return;

    const originHeader = request.headers.origin;
    if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
      if (!allowedOrigins.has(normalizeOrigin(originHeader))) {
        throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site request blocked');
      }
      return;
    }

    if (env.NODE_ENV === 'production') {
      const refererHeader = request.headers.referer;
      if (typeof refererHeader === 'string' && refererHeader.trim().length > 0) {
        let refererOrigin: string;
        try {
          refererOrigin = normalizeOrigin(new URL(refererHeader).origin);
        } catch {
          throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site request blocked');
        }
        if (!allowedOrigins.has(refererOrigin)) {
          throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site request blocked');
        }
        return;
      }
      throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site request blocked');
    }
  });
}
