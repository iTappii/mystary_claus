import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bot, type Transformer } from 'grammy';
import type { BotFullInfo, Update } from 'grammy/types';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  telegramAuthToken: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
}));

const envMock = vi.hoisted(() => ({
  NODE_ENV: 'test' as const,
  TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN',
  APP_PUBLIC_URL: 'https://mysteryclaus.app',
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: prismaMock,
}));

vi.mock('../config/env.js', () => ({
  env: envMock,
}));

import { getBot, startTelegramBot, stopTelegramBot } from '../bot/index.js';
import { tBackend } from '../lib/i18n.js';

interface RecordedApiCall {
  method: string;
  payload: Record<string, unknown>;
}

const TEST_BOT_INFO: BotFullInfo = {
  id: 999000,
  is_bot: true,
  first_name: 'Mystery Claus',
  username: 'mysteryclaus_bot',
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

let updateCounter = 1;

function makeStartUpdate(options: {
  text?: string;
  chatId?: number;
  chatType?: 'private' | 'group' | 'supergroup';
  userId?: number;
  firstName?: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
}): Update {
  const text = options.text ?? '/start';
  const chatId = options.chatId ?? 70001;
  const chatType = options.chatType ?? 'private';
  const userId = options.userId ?? 555001;
  const commandLength = text.split(' ')[0].length;

  const chat =
    chatType === 'private'
      ? {
          id: chatId,
          type: 'private' as const,
          first_name: options.firstName ?? 'Santa',
        }
      : {
          id: chatId,
          type: chatType,
          title: 'Secret Santa Group',
        };

  return {
    update_id: updateCounter++,
    message: {
      message_id: updateCounter,
      date: Math.floor(Date.now() / 1000),
      chat,
      from: {
        id: userId,
        is_bot: false,
        first_name: options.firstName ?? 'Santa',
        ...(options.lastName ? { last_name: options.lastName } : {}),
        ...(options.username ? { username: options.username } : {}),
        ...(options.languageCode !== undefined ? { language_code: options.languageCode } : {}),
      },
      text,
      entities: [
        {
          offset: 0,
          length: commandLength,
          type: 'bot_command',
        },
      ],
    },
  };
}

describe('Telegram Bot /start command handlers', () => {
  let apiCalls: RecordedApiCall[];
  let activeBot: Bot;

  async function bootBotWithRecorder(): Promise<Bot> {
    await startTelegramBot();
    const instance = getBot();
    if (!instance) {
      throw new Error('Expected Telegram bot instance to be initialized');
    }

    instance.botInfo = TEST_BOT_INFO;

    const interceptor: Transformer = async (_prev, method, payload) => {
      apiCalls.push({
        method,
        payload: payload as unknown as Record<string, unknown>,
      });

      const fakeResult = {
        ok: true as const,
        result: {
          message_id: 100,
          date: Math.floor(Date.now() / 1000),
          chat: { id: 70001, type: 'private' as const },
          text: '',
        },
      };
      return fakeResult as unknown as Awaited<ReturnType<Transformer>>;
    };

    instance.api.config.use(interceptor);
    return instance;
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    apiCalls = [];
    envMock.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN';
    envMock.APP_PUBLIC_URL = 'https://mysteryclaus.app';

    vi.spyOn(Bot.prototype, 'start').mockResolvedValue(undefined);
    vi.spyOn(Bot.prototype, 'stop').mockResolvedValue(undefined);

    activeBot = await bootBotWithRecorder();
  });

  afterEach(async () => {
    await stopTelegramBot();
    vi.restoreAllMocks();
  });

  describe('Bot lifecycle', () => {
    it('skips initialization cleanly when TELEGRAM_BOT_TOKEN is not set', async () => {
      await stopTelegramBot();
      envMock.TELEGRAM_BOT_TOKEN = '';

      await startTelegramBot();
      expect(getBot()).toBeNull();
    });
  });

  describe('Private-chat-only security guard', () => {
    it.each(['group', 'supergroup'] as const)(
      'rejects /start in a %s chat with private-chat-only warning and never updates telegramChatId',
      async (chatType) => {
        await activeBot.handleUpdate(
          makeStartUpdate({
            text: '/start auth_secret-token-123',
            chatId: -100987654,
            chatType,
            userId: 444111,
            firstName: 'Aigerim',
            languageCode: 'en',
          }),
        );

        expect(apiCalls).toHaveLength(1);
        expect(apiCalls[0].method).toBe('sendMessage');
        expect(apiCalls[0].payload.chat_id).toBe(-100987654);
        expect(apiCalls[0].payload.text).toBe(tBackend('en', 'bot.privateChatOnly'));

        expect(prismaMock.telegramAuthToken.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.telegramAuthToken.update).not.toHaveBeenCalled();
        expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
        expect(prismaMock.user.create).not.toHaveBeenCalled();
        expect(prismaMock.user.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('/start auth_<token> login deep-link', () => {
    it.each([
      { languageCode: 'kk', expectedLocale: 'kk' as const },
      { languageCode: 'en-US', expectedLocale: 'en' as const },
      { languageCode: 'ru', expectedLocale: 'ru' as const },
      { languageCode: undefined, expectedLocale: 'ru' as const },
    ])(
      'creates a new user with avatarUrl 🎅 and locale $expectedLocale from language_code=$languageCode and confirms token',
      async ({ languageCode, expectedLocale }) => {
        const futureExpiry = new Date(Date.now() + 10 * 60_000);
        prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
          id: 'tok_row_1',
          token: 'valid_login_token',
          purpose: 'LOGIN',
          userId: null,
          confirmed: false,
          expiresAt: futureExpiry,
        });
        prismaMock.user.findUnique.mockResolvedValue(null);
        prismaMock.user.create.mockResolvedValue({
          id: 'usr_new_1',
          telegramId: '888001',
          telegramUsername: 'nurlan_dev',
          telegramChatId: '999001',
          displayName: 'Nurlan Alimov',
          avatarUrl: '🎅',
          locale: expectedLocale,
          isDeleted: false,
        });
        prismaMock.telegramAuthToken.update.mockResolvedValue({});

        await activeBot.handleUpdate(
          makeStartUpdate({
            text: '/start auth_valid_login_token',
            chatId: 999001,
            chatType: 'private',
            userId: 888001,
            firstName: 'Nurlan',
            lastName: 'Alimov',
            username: 'nurlan_dev',
            languageCode,
          }),
        );

        expect(prismaMock.user.create).toHaveBeenCalledWith({
          data: {
            telegramId: '888001',
            telegramUsername: 'nurlan_dev',
            telegramChatId: '999001',
            displayName: 'Nurlan Alimov',
            avatarUrl: '🎅',
            locale: expectedLocale,
          },
        });
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.telegramAuthToken.update).toHaveBeenCalledWith({
          where: { id: 'tok_row_1' },
          data: { confirmed: true, userId: 'usr_new_1' },
        });

        expect(apiCalls).toHaveLength(1);
        expect(apiCalls[0].method).toBe('sendMessage');
        expect(apiCalls[0].payload.text).toBe(
          tBackend(expectedLocale, 'bot.authConfirmed', { name: 'Nurlan Alimov' }),
        );
      },
    );

    it('reactivates a soft-deleted existing user and refreshes telegramChatId on /start auth_<token>', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_row_2',
        token: 'relogin_token',
        purpose: 'LOGIN',
        userId: null,
        confirmed: false,
        expiresAt: new Date(Date.now() + 60_000),
      });
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'usr_existing_1',
        telegramId: '888002',
        telegramUsername: 'old_handle',
        telegramChatId: '111111',
        displayName: 'Returning Santa',
        avatarUrl: '🎅',
        locale: 'kk',
        isDeleted: true,
      });
      prismaMock.user.update.mockResolvedValue({
        id: 'usr_existing_1',
        telegramId: '888002',
        telegramUsername: 'new_handle',
        telegramChatId: '222222',
        displayName: 'Returning Santa',
        avatarUrl: '🎅',
        locale: 'kk',
        isDeleted: false,
      });
      prismaMock.telegramAuthToken.update.mockResolvedValue({});

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start auth_relogin_token',
          chatId: 222222,
          userId: 888002,
          firstName: 'Returning',
          username: 'new_handle',
          languageCode: 'ru',
        }),
      );

      expect(prismaMock.user.create).not.toHaveBeenCalled();
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'usr_existing_1' },
        data: {
          telegramUsername: 'new_handle',
          telegramChatId: '222222',
          isDeleted: false,
        },
      });
      expect(prismaMock.telegramAuthToken.update).toHaveBeenCalledWith({
        where: { id: 'tok_row_2' },
        data: { confirmed: true, userId: 'usr_existing_1' },
      });
      expect(apiCalls[0].payload.text).toBe(
        tBackend('kk', 'bot.authConfirmed', { name: 'Returning Santa' }),
      );
    });

    it('recovers from concurrent P2002 race condition during user creation', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_race',
        token: 'race_tok',
        purpose: 'LOGIN',
        userId: null,
        confirmed: false,
        expiresAt: new Date(Date.now() + 60_000),
      });
      prismaMock.user.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'usr_race_1',
          telegramId: '888003',
          telegramUsername: 'race_user',
          telegramChatId: '333333',
          displayName: 'Race User',
          avatarUrl: '🎅',
          locale: 'en',
          isDeleted: false,
        });
      prismaMock.user.create.mockRejectedValue(Object.assign(new Error('Unique constraint'), { code: 'P2002' }));
      prismaMock.telegramAuthToken.update.mockResolvedValue({});

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start auth_race_tok',
          chatId: 333333,
          userId: 888003,
          firstName: 'Race',
          lastName: 'User',
          username: 'race_user',
          languageCode: 'en',
        }),
      );

      expect(prismaMock.telegramAuthToken.update).toHaveBeenCalledWith({
        where: { id: 'tok_race' },
        data: { confirmed: true, userId: 'usr_race_1' },
      });
      expect(apiCalls[0].payload.text).toBe(
        tBackend('en', 'bot.authConfirmed', { name: 'Race User' }),
      );
    });

    it('replies with invalid/expired token message for expired auth token', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_exp',
        token: 'expired_tok',
        purpose: 'LOGIN',
        userId: null,
        confirmed: false,
        expiresAt: new Date(Date.now() - 60_000),
      });

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start auth_expired_tok',
          chatId: 777001,
          userId: 666001,
          languageCode: 'en',
        }),
      );

      expect(apiCalls).toHaveLength(1);
      expect(apiCalls[0].payload.text).toBe(tBackend('en', 'bot.invalidToken'));
      expect(prismaMock.user.create).not.toHaveBeenCalled();
      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.telegramAuthToken.update).not.toHaveBeenCalled();
    });

    it('replies with invalid token message for missing or already-confirmed auth token', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValueOnce(null);

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start auth_unknown_tok',
          chatId: 777002,
          userId: 666002,
          languageCode: 'kk',
        }),
      );

      expect(apiCalls[0].payload.text).toBe(tBackend('kk', 'bot.invalidToken'));

      prismaMock.telegramAuthToken.findUnique.mockResolvedValueOnce({
        id: 'tok_used',
        token: 'used_tok',
        purpose: 'LOGIN',
        userId: 'usr_1',
        confirmed: true,
        expiresAt: new Date(Date.now() + 60_000),
      });

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start auth_used_tok',
          chatId: 777002,
          userId: 666002,
          languageCode: 'ru',
        }),
      );

      expect(apiCalls[1].payload.text).toBe(tBackend('ru', 'bot.invalidToken'));
      expect(prismaMock.telegramAuthToken.update).not.toHaveBeenCalled();
    });
  });

  describe('/start link_<token> account linking', () => {
    it('links Telegram account to an active user and confirms token', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_link_1',
        token: 'valid_link_tok',
        purpose: 'LINK',
        userId: 'usr_email_1',
        confirmed: false,
        expiresAt: new Date(Date.now() + 5 * 60_000),
      });
      prismaMock.user.findUnique
        .mockResolvedValueOnce({
          id: 'usr_email_1',
          isDeleted: false,
          locale: 'kk',
        })
        .mockResolvedValueOnce(null);
      prismaMock.user.update.mockResolvedValue({ id: 'usr_email_1' });
      prismaMock.telegramAuthToken.update.mockResolvedValue({});

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start link_valid_link_tok',
          chatId: 505001,
          userId: 404001,
          username: 'dana_kz',
          languageCode: 'ru',
        }),
      );

      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'usr_email_1' },
        data: {
          telegramId: '404001',
          telegramUsername: 'dana_kz',
          telegramChatId: '505001',
        },
      });
      expect(prismaMock.telegramAuthToken.update).toHaveBeenCalledWith({
        where: { id: 'tok_link_1' },
        data: { confirmed: true },
      });
      expect(apiCalls).toHaveLength(1);
      expect(apiCalls[0].payload.text).toBe(tBackend('kk', 'bot.linkConfirmed'));
    });

    it('rejects linking to a soft-deleted user (isDeleted: true)', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_link_deleted',
        token: 'deleted_user_tok',
        purpose: 'LINK',
        userId: 'usr_deleted_1',
        confirmed: false,
        expiresAt: new Date(Date.now() + 5 * 60_000),
      });
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'usr_deleted_1',
        isDeleted: true,
        locale: 'en',
      });

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start link_deleted_user_tok',
          chatId: 505002,
          userId: 404002,
          languageCode: 'en',
        }),
      );

      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.telegramAuthToken.update).not.toHaveBeenCalled();
      expect(apiCalls).toHaveLength(1);
      expect(apiCalls[0].payload.text).toBe(tBackend('en', 'bot.invalidToken'));
    });

    it('replies alreadyLinked when Telegram ID belongs to another user', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_link_owned',
        token: 'owned_tok',
        purpose: 'LINK',
        userId: 'usr_target',
        confirmed: false,
        expiresAt: new Date(Date.now() + 5 * 60_000),
      });
      prismaMock.user.findUnique
        .mockResolvedValueOnce({ id: 'usr_target', isDeleted: false, locale: 'ru' })
        .mockResolvedValueOnce({ id: 'usr_other' });

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start link_owned_tok',
          chatId: 505003,
          userId: 404003,
          languageCode: 'en',
        }),
      );

      expect(prismaMock.user.update).not.toHaveBeenCalled();
      expect(prismaMock.telegramAuthToken.update).not.toHaveBeenCalled();
      expect(apiCalls[0].payload.text).toBe(tBackend('ru', 'bot.alreadyLinked'));
    });

    it('handles Prisma P2002 unique violation conflict during link update gracefully', async () => {
      prismaMock.telegramAuthToken.findUnique.mockResolvedValue({
        id: 'tok_link_p2002',
        token: 'p2002_tok',
        purpose: 'LINK',
        userId: 'usr_target_2',
        confirmed: false,
        expiresAt: new Date(Date.now() + 5 * 60_000),
      });
      prismaMock.user.findUnique
        .mockResolvedValueOnce({ id: 'usr_target_2', isDeleted: false, locale: 'en' })
        .mockResolvedValueOnce(null);
      prismaMock.user.update.mockRejectedValue(
        Object.assign(new Error('Unique constraint failed on the fields: (`telegramId`)'), {
          code: 'P2002',
        }),
      );

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start link_p2002_tok',
          chatId: 505004,
          userId: 404004,
          languageCode: 'ru',
        }),
      );

      expect(prismaMock.telegramAuthToken.update).not.toHaveBeenCalled();
      expect(apiCalls).toHaveLength(1);
      expect(apiCalls[0].payload.text).toBe(tBackend('en', 'bot.alreadyLinked'));
    });
  });

  describe('Plain /start welcome message', () => {
    it('sends localized welcome message with web_app button for https APP_PUBLIC_URL', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start',
          chatId: 808001,
          userId: 303001,
          languageCode: 'kk',
        }),
      );

      expect(apiCalls).toHaveLength(1);
      expect(apiCalls[0].method).toBe('sendMessage');
      expect(apiCalls[0].payload.text).toBe(tBackend('kk', 'bot.welcome'));
      expect(apiCalls[0].payload.reply_markup).toEqual({
        inline_keyboard: [
          [
            {
              text: tBackend('kk', 'app.openButton'),
              web_app: { url: 'https://mysteryclaus.app' },
            },
          ],
        ],
      });
    });

    it('uses existing active user locale over Telegram language_code and falls back to url button for http', async () => {
      envMock.APP_PUBLIC_URL = 'http://localhost:5173,https://backup.example.com';
      prismaMock.user.findUnique.mockResolvedValue({
        locale: 'en',
        isDeleted: false,
      });

      await activeBot.handleUpdate(
        makeStartUpdate({
          text: '/start',
          chatId: 808002,
          userId: 303002,
          languageCode: 'ru',
        }),
      );

      expect(apiCalls).toHaveLength(1);
      expect(apiCalls[0].payload.text).toBe(tBackend('en', 'bot.welcome'));
      expect(apiCalls[0].payload.reply_markup).toEqual({
        inline_keyboard: [
          [
            {
              text: tBackend('en', 'app.openButton'),
              url: 'http://localhost:5173',
            },
          ],
        ],
      });
    });
  });
});
