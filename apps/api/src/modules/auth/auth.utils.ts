import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { FastifyReply } from 'fastify';
import type { User } from '@prisma/client';
import { env } from '../../config/env.js';

export const SESSION_COOKIE_NAME = 'mc_token';

export interface SafeUserDto {
  id: string;
  email: string | null;
  telegramUsername: string | null;
  telegramLinked: boolean;
  displayName: string;
  avatarUrl: string | null;
  locale: string;
  createdAt: string;
}

export function serializeUser(user: User): SafeUserDto {
  return {
    id: user.id,
    email: user.email,
    telegramUsername: user.telegramUsername,
    telegramLinked: Boolean(user.telegramId && user.telegramChatId),
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    locale: user.locale,
    createdAt: user.createdAt.toISOString(),
  };
}

export function signSessionToken(userId: string): string {
  return jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: '14d' });
}

export function verifySessionToken(token: string): { sub: string } {
  return jwt.verify(token, env.JWT_SECRET) as { sub: string };
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  const isProd = env.NODE_ENV === 'production';
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: 60 * 60 * 24 * 14,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  const isProd = env.NODE_ENV === 'production';
  reply.clearCookie(SESSION_COOKIE_NAME, {
    path: '/',
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
  });
}

export interface VerifiedTelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
}

/**
 * Verifies Telegram Mini App `initData` HMAC-SHA256 signature per official Telegram spec.
 */
export function verifyTelegramWebAppInitData(
  initData: string,
  botToken: string,
): VerifiedTelegramWebAppUser | null {
  if (!initData || !botToken) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const authDateRaw = params.get('auth_date');
  if (!authDateRaw) return null;
  const authDate = Number(authDateRaw);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || nowSec - authDate > 86_400 || authDate - nowSec > 300) {
    return null;
  }

  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const expectedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (
    hashBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(hashBuf, expectedBuf)
  ) {
    return null;
  }

  const userJson = params.get('user');
  if (!userJson) return null;

  try {
    const parsed = JSON.parse(userJson) as VerifiedTelegramWebAppUser;
    if (typeof parsed.id !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}
