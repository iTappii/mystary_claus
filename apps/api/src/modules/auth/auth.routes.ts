import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { LoginSchema, RegisterSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth } from './auth.middleware.js';
import {
  clearSessionCookie,
  serializeUser,
  setSessionCookie,
  signSessionToken,
  verifyTelegramWebAppInitData,
} from './auth.utils.js';

const TelegramWebAppSchema = z.object({
  initData: z.string().min(10),
});

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  // Email + Password Registration
  app.post('/api/auth/register', async (request, reply) => {
    const body = RegisterSchema.parse(request.body);
    const normalizedEmail = body.email.toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        displayName: body.displayName,
        avatarUrl: body.avatarUrl ?? '🎅',
        locale: body.locale ?? 'ru',
      },
    });

    const token = signSessionToken(user.id);
    setSessionCookie(reply, token);

    return reply.status(201).send({
      token,
      user: serializeUser(user),
    });
  });

  // Email + Password Login
  app.post('/api/auth/login', async (request, reply) => {
    const body = LoginSchema.parse(request.body);
    const normalizedEmail = body.email.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || user.isDeleted || !user.passwordHash) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const token = signSessionToken(user.id);
    setSessionCookie(reply, token);

    return {
      token,
      user: serializeUser(user),
    };
  });

  // Logout
  app.post('/api/auth/logout', async (_request, reply) => {
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  // Seamless Telegram Mini App Login (HMAC-SHA256 verified)
  app.post('/api/auth/telegram/webapp', async (request, reply) => {
    if (!env.TELEGRAM_BOT_TOKEN) {
      throw new AppError(503, 'BOT_NOT_CONFIGURED', 'Telegram bot is not configured on the server');
    }

    const { initData } = TelegramWebAppSchema.parse(request.body);
    const tgUser = verifyTelegramWebAppInitData(initData, env.TELEGRAM_BOT_TOKEN);
    if (!tgUser) {
      throw new AppError(401, 'INVALID_TELEGRAM_DATA', 'Invalid Telegram Mini App signature');
    }

    const telegramId = String(tgUser.id);
    const displayName =
      [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim() ||
      tgUser.username ||
      'Santa Participant';

    const locale =
      tgUser.language_code === 'kk' || tgUser.language_code === 'en'
        ? tgUser.language_code
        : 'ru';

    let user = await prisma.user.findUnique({ where: { telegramId } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          telegramId,
          telegramUsername: tgUser.username ?? null,
          telegramChatId: telegramId,
          displayName,
          avatarUrl: tgUser.photo_url ?? '🎅',
          locale,
        },
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          telegramUsername: tgUser.username ?? user.telegramUsername,
          telegramChatId: user.telegramChatId ?? telegramId,
          avatarUrl: user.avatarUrl ?? tgUser.photo_url ?? '🎅',
          isDeleted: false,
        },
      });
    }

    const token = signSessionToken(user.id);
    setSessionCookie(reply, token);

    return {
      token,
      user: serializeUser(user),
    };
  });

  // Start Telegram Bot deep-link login from regular web browser
  app.post('/api/auth/telegram/start', async () => {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_BOT_USERNAME) {
      throw new AppError(
        503,
        'BOT_NOT_CONFIGURED',
        'Вход через Telegram временно недоступен. Пожалуйста, войдите по Email.',
      );
    }

    const token = crypto.randomBytes(20).toString('hex');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await prisma.telegramAuthToken.create({
      data: {
        token,
        purpose: 'LOGIN',
        expiresAt,
      },
    });

    const botUsername = env.TELEGRAM_BOT_USERNAME.replace(/^@/, '');
    return {
      token,
      botUrl: `https://t.me/${botUsername}?start=auth_${token}`,
      expiresAt: expiresAt.toISOString(),
    };
  });

  // Poll Telegram Bot deep-link login confirmation
  app.get<{ Params: { token: string } }>(
    '/api/auth/telegram/poll/:token',
    async (request, reply) => {
      const record = await prisma.telegramAuthToken.findUnique({
        where: { token: request.params.token },
        include: { user: true },
      });

      if (!record || record.purpose !== 'LOGIN' || record.expiresAt < new Date()) {
        return { status: 'EXPIRED' as const };
      }

      if (!record.confirmed || !record.user) {
        return { status: 'PENDING' as const };
      }

      if (record.user.isDeleted) {
        await prisma.telegramAuthToken.delete({ where: { id: record.id } }).catch(() => {});
        return { status: 'EXPIRED' as const };
      }

      // Consume token on successful poll so it cannot be replayed
      await prisma.telegramAuthToken.delete({ where: { id: record.id } }).catch(() => {});

      const sessionToken = signSessionToken(record.user.id);
      setSessionCookie(reply, sessionToken);

      return {
        status: 'CONFIRMED' as const,
        token: sessionToken,
        user: serializeUser(record.user),
      };
    },
  );

  // Start linking Telegram to an existing Email account
  app.post(
    '/api/auth/telegram/link',
    { preHandler: [requireAuth] },
    async (request) => {
      if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_BOT_USERNAME) {
        throw new AppError(
          503,
          'BOT_NOT_CONFIGURED',
          'Telegram bot is not configured on the server yet.',
        );
      }

      const token = crypto.randomBytes(20).toString('hex');
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      await prisma.telegramAuthToken.create({
        data: {
          token,
          purpose: 'LINK',
          userId: request.currentUser!.id,
          expiresAt,
        },
      });

      const botUsername = env.TELEGRAM_BOT_USERNAME.replace(/^@/, '');
      return {
        token,
        botUrl: `https://t.me/${botUsername}?start=link_${token}`,
        expiresAt: expiresAt.toISOString(),
      };
    },
  );
}
