import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../server.js';

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

describe('HTTP API security & route guards', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Protected endpoints require authentication (401 UNAUTHORIZED)', () => {
    const protectedEndpoints: Array<{ method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; url: string }> =
      [
        { method: 'GET', url: '/api/me' },
        { method: 'PATCH', url: '/api/me' },
        { method: 'POST', url: '/api/me/avatar' },
        { method: 'DELETE', url: '/api/me' },
        { method: 'POST', url: '/api/auth/telegram/link' },
        { method: 'GET', url: '/api/groups' },
        { method: 'POST', url: '/api/groups' },
        { method: 'POST', url: '/api/groups/join' },
        { method: 'GET', url: '/api/groups/g1' },
        { method: 'PATCH', url: '/api/groups/g1' },
        { method: 'DELETE', url: '/api/groups/g1' },
        { method: 'POST', url: '/api/groups/g1/leave' },
        { method: 'DELETE', url: '/api/groups/g1/members/m1' },
        { method: 'GET', url: '/api/groups/g1/exclusions' },
        { method: 'POST', url: '/api/groups/g1/exclusions' },
        { method: 'DELETE', url: '/api/groups/g1/exclusions/e1' },
        { method: 'GET', url: '/api/groups/g1/my-wishlist' },
        { method: 'PATCH', url: '/api/groups/g1/my-wishlist' },
        { method: 'POST', url: '/api/groups/g1/my-wishlist/items' },
        { method: 'PATCH', url: '/api/groups/g1/my-wishlist/items/i1' },
        { method: 'DELETE', url: '/api/groups/g1/my-wishlist/items/i1' },
        { method: 'POST', url: '/api/marketplace/parse' },
        { method: 'GET', url: '/api/groups/g1/ai-wishlist/messages' },
        { method: 'POST', url: '/api/groups/g1/ai-wishlist/messages' },
        { method: 'POST', url: '/api/groups/g1/ai-gift-ideas' },
        { method: 'GET', url: '/api/groups/fake/my-assignment' },
        { method: 'PATCH', url: '/api/groups/g1/my-assignment/bought' },
        { method: 'PATCH', url: '/api/groups/g1/my-assignment/delivery' },
        { method: 'GET', url: '/api/groups/fake/my-incoming' },
        { method: 'PATCH', url: '/api/groups/g1/my-incoming/received' },
        { method: 'POST', url: '/api/groups/g1/my-incoming/thank-you' },
        { method: 'GET', url: '/api/groups/fake/reveal' },
        { method: 'POST', url: '/api/groups/fake/reveal' },
        { method: 'GET', url: '/api/groups/fake/detective' },
        { method: 'POST', url: '/api/groups/fake/detective/rounds' },
        { method: 'DELETE', url: '/api/groups/fake/detective/rounds/r1' },
        { method: 'PATCH', url: '/api/groups/fake/detective/settings' },
        { method: 'POST', url: '/api/groups/fake/detective/rounds/r1/clue' },
        { method: 'POST', url: '/api/groups/fake/detective/guess' },
        { method: 'GET', url: '/api/groups/fake/chat/santa' },
        { method: 'GET', url: '/api/groups/fake/chat/unread' },
        { method: 'POST', url: '/api/groups/g1/chat/recipient' },
        { method: 'POST', url: '/api/groups/g1/chat/recipient/read' },
        { method: 'POST', url: '/api/groups/fake/draw' },
        { method: 'GET', url: '/api/notifications' },
        { method: 'PATCH', url: '/api/notifications/n1/read' },
        { method: 'PATCH', url: '/api/notifications/read-all' },
      ];

    for (const { method, url } of protectedEndpoints) {
      it(`rejects unauthenticated ${method} ${url} with 401 UNAUTHORIZED`, async () => {
        const res = await app.inject({
          method,
          url,
          ...(method === 'POST' || method === 'PATCH' ? { payload: {} } : {}),
        });

        expect(res.statusCode).toBe(401);
        const body = res.json<ErrorResponse>();
        expect(body.error.code).toBe('UNAUTHORIZED');
      });
    }

    it('rejects malformed Bearer tokens with 401 INVALID_TOKEN', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/me',
        headers: {
          authorization: 'Bearer tampered.jwt.token',
        },
      });

      expect(res.statusCode).toBe(401);
      const body = res.json<ErrorResponse>();
      expect(body.error.code).toBe('INVALID_TOKEN');
    });
  });

  describe('Auth payload validation (400 VALIDATION_ERROR)', () => {
    it('rejects registration with weak password', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          email: 'santa@example.com',
          password: '123',
          displayName: 'Santa',
        },
      });

      expect(res.statusCode).toBe(400);
      const body = res.json<ErrorResponse>();
      expect(body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects registration with invalid email', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          email: 'not-an-email',
          password: 'strongpassword123',
          displayName: 'Santa',
        },
      });

      expect(res.statusCode).toBe(400);
      const body = res.json<ErrorResponse>();
      expect(body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects login with invalid email or empty password', async () => {
      const badEmailRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'invalid-email',
          password: 'password123',
        },
      });

      expect(badEmailRes.statusCode).toBe(400);
      expect(badEmailRes.json<ErrorResponse>().error.code).toBe('VALIDATION_ERROR');

      const emptyPassRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'santa@example.com',
          password: '',
        },
      });

      expect(emptyPassRes.statusCode).toBe(400);
      expect(emptyPassRes.json<ErrorResponse>().error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Logout and Telegram WebApp guard', () => {
    it('POST /api/auth/logout returns 204 and clears mc_token cookie', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
      });

      expect(res.statusCode).toBe(204);
      const setCookieHeader = res.headers['set-cookie'];
      const serializedCookies = Array.isArray(setCookieHeader)
        ? setCookieHeader.join('; ')
        : String(setCookieHeader ?? '');

      expect(serializedCookies).toContain('mc_token=');
      expect(serializedCookies.toLowerCase()).toMatch(/expires=thu, 01 jan 1970|max-age=0/);
    });

    it('POST /api/auth/telegram/webapp rejects tampered initData with 401 or 503 (never 200)', async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const tamperedInitData = new URLSearchParams({
        auth_date: String(nowSec),
        user: JSON.stringify({ id: 999999, first_name: 'Tampered' }),
        hash: '0'.repeat(64),
      }).toString();

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/telegram/webapp',
        payload: { initData: tamperedInitData },
      });

      expect(res.statusCode).not.toBe(200);
      expect([401, 503]).toContain(res.statusCode);
      const body = res.json<ErrorResponse>();
      expect(['INVALID_TELEGRAM_DATA', 'BOT_NOT_CONFIGURED']).toContain(body.error.code);
    });
  });
});
