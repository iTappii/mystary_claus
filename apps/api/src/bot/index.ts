import { Bot, InlineKeyboard } from 'grammy';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';

let bot: Bot | null = null;

export function getBot(): Bot | null {
  return bot;
}

export async function startTelegramBot(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    console.info('[TelegramBot] TELEGRAM_BOT_TOKEN is not set — skipping bot startup.');
    return;
  }

  bot = new Bot(env.TELEGRAM_BOT_TOKEN);

  bot.command('start', async (ctx) => {
    const payload = ctx.match?.trim();
    const tgUser = ctx.from;
    const chatId = ctx.chat?.id ? String(ctx.chat.id) : undefined;

    if (!tgUser || !chatId) return;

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
        await ctx.reply(
          'Ссылка входа устарела или уже использована. Вернитесь в приложение и попробуйте снова.',
        );
        return;
      }

      if (payload.startsWith('auth_') && tokenRecord.purpose === 'LOGIN') {
        let user = await prisma.user.findUnique({ where: { telegramId } });
        if (!user) {
          user = await prisma.user.create({
            data: {
              telegramId,
              telegramUsername: tgUser.username ?? null,
              telegramChatId: chatId,
              displayName,
            },
          });
        } else {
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

        await ctx.reply(
          `🎅 Привет, ${user.displayName}!\n\nВход в Mystery Claus подтверждён — возвращайся в браузер. Сюда будут приходить мгновенные уведомления о жеребьёвке и анонимных сообщениях!`,
        );
        return;
      }

      if (payload.startsWith('link_') && tokenRecord.purpose === 'LINK' && tokenRecord.userId) {
        const existingOwner = await prisma.user.findUnique({ where: { telegramId } });
        if (existingOwner && existingOwner.id !== tokenRecord.userId) {
          await ctx.reply(
            'Этот Telegram-аккаунт уже привязан к другому профилю Mystery Claus.',
          );
          return;
        }

        await prisma.user.update({
          where: { id: tokenRecord.userId },
          data: {
            telegramId,
            telegramUsername: tgUser.username ?? null,
            telegramChatId: chatId,
          },
        });

        await prisma.telegramAuthToken.update({
          where: { id: tokenRecord.id },
          data: { confirmed: true },
        });

        await ctx.reply(
          '✅ Telegram успешно привязан к твоему профилю Mystery Claus! Теперь все уведомления будут приходить сюда.',
        );
        return;
      }
    }

    const primaryAppUrl = env.APP_PUBLIC_URL.split(',')[0].trim().replace(/\/$/, '');
    const keyboard = new InlineKeyboard();
    if (primaryAppUrl.startsWith('https://')) {
      keyboard.webApp('🎁 Открыть Mystery Claus', primaryAppUrl);
    } else {
      keyboard.url('🎁 Открыть Mystery Claus', primaryAppUrl);
    }

    await ctx.reply(
      '🎄 Добро пожаловать в Mystery Claus!\n\nОрганизуй анонимный обмен подарками «Тайный Санта» с ИИ-вишлистом, анонимным чатом и доставкой до ПВЗ.',
      { reply_markup: keyboard },
    );
  });

  bot.catch((err) => {
    console.error('[TelegramBot] Error:', err.error);
  });

  // Start long-polling asynchronously so it does not block Fastify startup
  void bot.start({
    onStart: (botInfo) => {
      console.info(`[TelegramBot] Started as @${botInfo.username}`);
    },
  });
}

export async function stopTelegramBot(): Promise<void> {
  if (bot) {
    await bot.stop();
    bot = null;
  }
}
