import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { User } from '@prisma/client';
import {
  serializeUser,
  signSessionToken,
  verifySessionToken,
  verifyTelegramWebAppInitData,
} from '../modules/auth/auth.utils.js';

function buildSignedInitData(fields: Record<string, string>, botToken: string): string {
  const params = new URLSearchParams(fields);
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const hash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  params.set('hash', hash);
  return params.toString();
}

describe('verifyTelegramWebAppInitData', () => {
  const botToken = '123456789:test-bot-token-secret-value';

  it('verifies a valid HMAC-SHA256 signed Telegram WebApp initData payload', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const userPayload = {
      id: 424242,
      first_name: 'Aigerim',
      last_name: 'Nurlan',
      username: 'aigerim_n',
      language_code: 'kk',
    };

    const initData = buildSignedInitData(
      {
        auth_date: String(nowSec - 30),
        query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
        user: JSON.stringify(userPayload),
      },
      botToken,
    );

    const verified = verifyTelegramWebAppInitData(initData, botToken);
    expect(verified).toEqual(userPayload);
  });

  it('rejects a tampered hash', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const initData = buildSignedInitData(
      {
        auth_date: String(nowSec),
        user: JSON.stringify({ id: 1001, first_name: 'Timur' }),
      },
      botToken,
    );

    const params = new URLSearchParams(initData);
    const originalHash = params.get('hash')!;
    const flippedFirstChar = originalHash[0] === 'a' ? 'b' : 'a';
    params.set('hash', flippedFirstChar + originalHash.slice(1));

    expect(verifyTelegramWebAppInitData(params.toString(), botToken)).toBeNull();
  });

  it('rejects a payload signed with a different bot token', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const initData = buildSignedInitData(
      {
        auth_date: String(nowSec),
        user: JSON.stringify({ id: 1002, first_name: 'Dana' }),
      },
      '999999999:wrong-bot-token',
    );

    expect(verifyTelegramWebAppInitData(initData, botToken)).toBeNull();
  });

  it('rejects an expired auth_date older than 24 hours', () => {
    const expiredSec = Math.floor(Date.now() / 1000) - 86_401;
    const initData = buildSignedInitData(
      {
        auth_date: String(expiredSec),
        user: JSON.stringify({ id: 1003, first_name: 'Arman' }),
      },
      botToken,
    );

    expect(verifyTelegramWebAppInitData(initData, botToken)).toBeNull();
  });

  it('rejects an auth_date far in the future (> 300s)', () => {
    const futureSec = Math.floor(Date.now() / 1000) + 600;
    const initData = buildSignedInitData(
      {
        auth_date: String(futureSec),
        user: JSON.stringify({ id: 1004, first_name: 'Sasha' }),
      },
      botToken,
    );

    expect(verifyTelegramWebAppInitData(initData, botToken)).toBeNull();
  });

  it('rejects payloads missing auth_date', () => {
    const initData = buildSignedInitData(
      {
        user: JSON.stringify({ id: 1005, first_name: 'NoDate' }),
      },
      botToken,
    );

    expect(verifyTelegramWebAppInitData(initData, botToken)).toBeNull();
  });

  it('rejects payloads missing user', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const initData = buildSignedInitData(
      {
        auth_date: String(nowSec),
        query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
      },
      botToken,
    );

    expect(verifyTelegramWebAppInitData(initData, botToken)).toBeNull();
  });

  it('rejects empty inputs and invalid user JSON', () => {
    expect(verifyTelegramWebAppInitData('', botToken)).toBeNull();
    expect(verifyTelegramWebAppInitData('hash=abc', '')).toBeNull();

    const nowSec = Math.floor(Date.now() / 1000);
    const malformedUserInitData = buildSignedInitData(
      {
        auth_date: String(nowSec),
        user: '{not-valid-json',
      },
      botToken,
    );
    expect(verifyTelegramWebAppInitData(malformedUserInitData, botToken)).toBeNull();
  });
});

describe('signSessionToken and verifySessionToken', () => {
  it('signs and verifies a session JWT round-trip', () => {
    const token = signSessionToken('usr_cuid_12345');
    expect(typeof token).toBe('string');
    expect(token.split('.')).toHaveLength(3);

    const decoded = verifySessionToken(token);
    expect(decoded.sub).toBe('usr_cuid_12345');
  });

  it('throws on tampered or malformed tokens', () => {
    const token = signSessionToken('usr_cuid_12345');
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.invalid_signature`;

    expect(() => verifySessionToken(tampered)).toThrow();
    expect(() => verifySessionToken('not.a.jwt')).toThrow();
  });
});

describe('serializeUser', () => {
  it('never exposes passwordHash, telegramChatId, telegramId, or isDeleted', () => {
    const dbUser: User = {
      id: 'usr_1',
      email: 'santa@example.com',
      passwordHash: '$2a$10$supersecrethashvalue',
      telegramId: '987654321',
      telegramUsername: 'secret_santa',
      telegramChatId: '987654321',
      displayName: 'Санта',
      avatarUrl: '🎅',
      locale: 'ru',
      isDeleted: false,
      tokenVersion: 0,
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      updatedAt: new Date('2026-12-02T10:00:00.000Z'),
    };

    const dto = serializeUser(dbUser);
    const json = JSON.stringify(dto);

    expect(dto).toEqual({
      id: 'usr_1',
      email: 'santa@example.com',
      telegramUsername: 'secret_santa',
      telegramLinked: true,
      displayName: 'Санта',
      avatarUrl: '🎅',
      locale: 'ru',
      createdAt: '2026-12-01T10:00:00.000Z',
    });

    expect('passwordHash' in dto).toBe(false);
    expect('telegramChatId' in dto).toBe(false);
    expect('telegramId' in dto).toBe(false);
    expect('isDeleted' in dto).toBe(false);
    expect(json).not.toContain('passwordHash');
    expect(json).not.toContain('supersecrethashvalue');
    expect(json).not.toContain('telegramChatId');
    expect(json).not.toContain('987654321');
  });

  it('sets telegramLinked to false when Telegram is not fully linked', () => {
    const emailOnlyUser: User = {
      id: 'usr_2',
      email: 'elf@example.com',
      passwordHash: '$2a$10$anotherhash',
      telegramId: null,
      telegramUsername: null,
      telegramChatId: null,
      displayName: 'Эльф',
      avatarUrl: null,
      locale: 'en',
      isDeleted: false,
      tokenVersion: 0,
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    };

    const dto = serializeUser(emailOnlyUser);
    expect(dto.telegramLinked).toBe(false);
    expect('passwordHash' in dto).toBe(false);
    expect('telegramChatId' in dto).toBe(false);
  });
});
