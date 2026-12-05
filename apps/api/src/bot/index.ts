import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Prisma } from '@prisma/client';
import { Bot, InlineKeyboard } from 'grammy';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { localeFromTelegramCode, normalizeLocale, tBackend } from '../lib/i18n.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const bundledWebIndex = path.resolve(__dirname, '../../../web/dist/index.html');

function resolvePrimaryMiniAppUrl(): string {
  const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/+$/, '');
  if (renderUrl && renderUrl.startsWith('https://') && fs.existsSync(bundledWebIndex)) {
    return renderUrl;
  }
  return env.APP_PUBLIC_URL.split(',')[0].trim().replace(/\/+$/, '');
}

let bot: Bot | null = null;

function isPrismaUniqueViolation(err: unknown): boolean {
  return (
    (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
    (typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: unknown }).code === 'P2002')
  );
}

function logBot(level: 'info' | 'warn' | 'error', message: string, extra?: Record<string, unknown>) {
  if (env.NODE_ENV === 'test') return;
  const stream = level === 'info' ? process.stdout : process.stderr;
  stream.write(
    `${JSON.stringify({
      level,
      service: 'TelegramBot',
      message,
      ...(extra ?? {}),
      timestamp: new Date().toISOString(),
    })}\n`,
  );
}

export function getBot(): Bot | null {
  return bot;
}

export async function startTelegramBot(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    logBot('info', 'TELEGRAM_BOT_TOKEN is not set — skipping bot startup.');
    return;
  }

  bot = new Bot(env.TELEGRAM_BOT_TOKEN);

  bot.command('start', async (ctx) => {
    const payload = ctx.match?.trim();
    const tgUser = ctx.from;
    const chatId = ctx.chat?.id ? String(ctx.chat.id) : undefined;

    if (!tgUser || !chatId) return;

    const tgLocale = localeFromTelegramCode(tgUser.language_code);

    // CRITICAL PRIVACY GUARD: Never authenticate, link, or store chatId from group/channel chats
    if (ctx.chat?.type !== 'private') {
      await ctx.reply(tBackend(tgLocale, 'bot.privateChatOnly'));
      return;
    }

    const telegramId = String(tgUser.id);
    const displayName =
      [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim() ||
      tgUser.username ||
      'Santa Participant';

    // Handle deep-link authentication or Telegram account linking
    if (payload && (payload.startsWith('auth_') || payload.startsWith('link_'))) {
      const tokenValue = payload.slice(5);
      const tokenRecord = await prisma.telegramAuthToken.findUnique({
        where: { token: tokenValue },
      });

      if (!tokenRecord || tokenRecord.confirmed || tokenRecord.expiresAt < new Date()) {
        await ctx.reply(tBackend(tgLocale, 'bot.invalidToken'));
        return;
      }

      if (payload.startsWith('auth_') && tokenRecord.purpose === 'LOGIN') {
        let user = await prisma.user.findUnique({ where: { telegramId } });
        if (!user) {
          try {
            user = await prisma.user.create({
              data: {
                telegramId,
                telegramUsername: tgUser.username ?? null,
                telegramChatId: chatId,
                displayName,
                avatarUrl: '🎅',
                locale: tgLocale,
              },
            });
          } catch (err) {
            if (isPrismaUniqueViolation(err)) {
              user = await prisma.user.findUnique({ where: { telegramId } });
            } else {
              throw err;
            }
          }
        }

        if (!user) {
          await ctx.reply(tBackend(tgLocale, 'bot.invalidToken'));
          return;
        }

        if (user.telegramChatId !== chatId || user.isDeleted || user.telegramUsername !== (tgUser.username ?? user.telegramUsername)) {
          user = await prisma.user.update({
            where: { id: user.id },
            data: {
              telegramUsername: tgUser.username ?? user.telegramUsername,
              telegramChatId: chatId,
              isDeleted: false,
            },
          });
        }

        await prisma.telegramAuthToken.update({
          where: { id: tokenRecord.id },
          data: { confirmed: true, userId: user.id },
        });

        const userLocale = normalizeLocale(user.locale);
        await ctx.reply(
          tBackend(userLocale, 'bot.authConfirmed', { name: user.displayName }),
        );
        return;
      }

      if (payload.startsWith('link_') && tokenRecord.purpose === 'LINK') {
        if (!tokenRecord.userId) {
          await ctx.reply(tBackend(tgLocale, 'bot.invalidToken'));
          return;
        }

        const targetUser = await prisma.user.findUnique({
          where: { id: tokenRecord.userId },
          select: { id: true, isDeleted: true, locale: true },
        });

        if (!targetUser || targetUser.isDeleted) {
          await ctx.reply(tBackend(tgLocale, 'bot.invalidToken'));
          return;
        }

        const replyLocale = normalizeLocale(targetUser.locale);

        const existingOwner = await prisma.user.findUnique({ where: { telegramId } });
        if (existingOwner && existingOwner.id !== targetUser.id) {
          await ctx.reply(tBackend(replyLocale, 'bot.alreadyLinked'));
          return;
        }

        try {
          await prisma.user.update({
            where: { id: targetUser.id },
            data: {
              telegramId,
              telegramUsername: tgUser.username ?? null,
              telegramChatId: chatId,
            },
          });
        } catch (err) {
          if (isPrismaUniqueViolation(err)) {
            await ctx.reply(tBackend(replyLocale, 'bot.alreadyLinked'));
            return;
          }
          throw err;
        }

        await prisma.telegramAuthToken.update({
          where: { id: tokenRecord.id },
          data: { confirmed: true },
        });

        await ctx.reply(tBackend(replyLocale, 'bot.linkConfirmed'));
        return;
      }

      await ctx.reply(tBackend(tgLocale, 'bot.invalidToken'));
      return;
    }

    const existingUser = await prisma.user.findUnique({
      where: { telegramId },
      select: { locale: true, isDeleted: true },
    });
    const welcomeLocale =
      existingUser && !existingUser.isDeleted ? normalizeLocale(existingUser.locale) : tgLocale;

    const primaryAppUrl = resolvePrimaryMiniAppUrl();
    const buttonLabel = tBackend(welcomeLocale, 'app.openButton');
    const keyboard = new InlineKeyboard();
    if (primaryAppUrl.startsWith('https://')) {
      keyboard.webApp(buttonLabel, primaryAppUrl);
    } else {
      keyboard.url(buttonLabel, primaryAppUrl);
    }

    await ctx.reply(tBackend(welcomeLocale, 'bot.welcome'), {
      reply_markup: keyboard,
    });
  });

  bot.catch((err) => {
    logBot('error', 'Bot middleware error', {
      error: err.error instanceof Error ? err.error.message : String(err.error),
    });
  });

  const activeBot = bot;
  // Start long-polling asynchronously with graceful error handling (invalid token / 409 conflict)
  void activeBot
    .start({
      onStart: (botInfo) => {
        logBot('info', `Started as @${botInfo.username}`);
        if (env.NODE_ENV === 'production') {
          const liveUrl = resolvePrimaryMiniAppUrl();
          if (liveUrl.startsWith('https://')) {
            void activeBot.api
              .setChatMenuButton({
                menu_button: {
                  type: 'web_app',
                  text: '🎁 Открыть',
                  web_app: { url: `${liveUrl}/?v=2` },
                },
              })
              .then(() => {
                logBot('info', `Configured Telegram Menu Button -> ${liveUrl}`);
              })
              .catch((err) => {
                logBot('warn', 'Failed to configure Telegram Menu Button automatically', {
                  error: err instanceof Error ? err.message : String(err),
                });
              });
          }
        }
      },
    })
    .catch((err) => {
      logBot('error', 'Telegram bot polling failed to start', {
        error: err instanceof Error ? err.message : String(err),
      });
      if (bot === activeBot) {
        bot = null;
      }
    });
}

export async function stopTelegramBot(): Promise<void> {
  if (bot) {
    const activeBot = bot;
    bot = null;
    try {
      await activeBot.stop();
    } catch (err) {
      logBot('warn', 'Error stopping Telegram bot', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
