import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { User } from '@prisma/client';

const cronMock = vi.hoisted(() => {
  const stop = vi.fn();
  let scheduledCallback: (() => void) | null = null;
  const schedule = vi.fn((_expr: string, cb: () => void) => {
    scheduledCallback = cb;
    return { stop };
  });
  return {
    schedule,
    stop,
    getCallback: () => scheduledCallback,
    resetCallback: () => {
      scheduledCallback = null;
    },
  };
});

const prismaMock = vi.hoisted(() => {
  const mock = {
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    group: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    groupMember: {
      findUnique: vi.fn(),
    },
    wishlist: {
      update: vi.fn(),
      upsert: vi.fn(),
    },
    wishlistItem: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    assignment: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    anonymousMessage: {
      updateMany: vi.fn(),
    },
    telegramAuthToken: {
      deleteMany: vi.fn(),
    },
  };
  return mock;
});

const notifyUserMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const executeGroupDrawMock = vi.hoisted(() => vi.fn().mockResolvedValue({ ok: true }));

vi.mock('node-cron', () => ({
  default: {
    schedule: cronMock.schedule,
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: prismaMock,
}));

vi.mock('../modules/notifications/notifications.service.js', () => ({
  notifyUser: notifyUserMock,
  setNotificationLogger: vi.fn(),
  closeMailer: vi.fn(),
  escapeHtml: (value: string) => value,
}));

vi.mock('../modules/draw/draw.service.js', () => ({
  executeGroupDraw: executeGroupDrawMock,
}));

import { env } from '../config/env.js';
import { buildApp } from '../server.js';
import { signSessionToken } from '../modules/auth/auth.utils.js';
import { startScheduler, stopScheduler } from '../jobs/scheduler.js';

interface ErrorBody {
  error: {
    code: string;
    message: string;
  };
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user_1',
    email: 'santa@example.com',
    passwordHash: '$2a$10$hash',
    telegramId: null,
    telegramUsername: null,
    telegramChatId: null,
    displayName: 'Алия',
    avatarUrl: '🎅',
    locale: 'ru',
    isDeleted: false,
    tokenVersion: 0,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function authHeaders(user: Pick<User, 'id' | 'tokenVersion'>, tvOverride?: number) {
  const token = signSessionToken(user.id, tvOverride ?? user.tokenVersion);
  return { authorization: `Bearer ${token}` };
}

describe('Backend domain route invariants & scheduler', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await stopScheduler();
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock),
    );
    prismaMock.$queryRaw.mockResolvedValue([{ id: 'grp_1' }]);
  });

  describe('Auth revocation (tokenVersion)', () => {
    it('rejects a valid JWT when tokenVersion (tv) does not match user.tokenVersion in DB', async () => {
      const user = makeUser({ id: 'user_revoked', tokenVersion: 3 });
      prismaMock.user.findUnique.mockResolvedValue(user);

      // Token signed with stale tokenVersion = 2
      const staleRes = await app.inject({
        method: 'GET',
        url: '/api/me',
        headers: authHeaders(user, 2),
      });

      expect(staleRes.statusCode).toBe(401);
      expect(staleRes.json<ErrorBody>().error.code).toBe('UNAUTHORIZED');

      // Token signed with current tokenVersion = 3 succeeds
      const freshRes = await app.inject({
        method: 'GET',
        url: '/api/me',
        headers: authHeaders(user, 3),
      });

      expect(freshRes.statusCode).toBe(200);
      expect(freshRes.json<{ user: { id: string } }>().user.id).toBe('user_revoked');
    });

    it('rejects a valid JWT when user is soft-deleted', async () => {
      const deletedUser = makeUser({ id: 'user_del', isDeleted: true, tokenVersion: 1 });
      prismaMock.user.findUnique.mockResolvedValue(deletedUser);

      const res = await app.inject({
        method: 'GET',
        url: '/api/me',
        headers: authHeaders(deletedUser, 1),
      });

      expect(res.statusCode).toBe(401);
      expect(res.json<ErrorBody>().error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('Groups invariants', () => {
    it('POST /api/groups rejects drawAt more than 5 minutes in the past with 400 INVALID_DATES', async () => {
      const user = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(user);

      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const res = await app.inject({
        method: 'POST',
        url: '/api/groups',
        headers: authHeaders(user),
        payload: {
          title: 'Office Santa',
          budgetAmount: 15000,
          currency: 'KZT',
          drawAt: tenMinutesAgo,
          eventDate: nextWeek,
          allowAnonymousDelivery: true,
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('INVALID_DATES');
      expect(prismaMock.group.create).not.toHaveBeenCalled();
    });

    it('DELETE /api/groups/:id succeeds (204) for organizer on OPEN group', async () => {
      const organizer = makeUser({ id: 'user_org' });
      prismaMock.user.findUnique.mockResolvedValue(organizer);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_open',
        organizerId: 'user_org',
        status: 'OPEN',
      });
      prismaMock.group.delete.mockResolvedValue({ id: 'grp_open' });

      const res = await app.inject({
        method: 'DELETE',
        url: '/api/groups/grp_open',
        headers: authHeaders(organizer),
      });

      expect(res.statusCode).toBe(204);
      expect(prismaMock.group.delete).toHaveBeenCalledWith({ where: { id: 'grp_open' } });
    });

    it('DELETE /api/groups/:id rejects non-organizer with 403 FORBIDDEN', async () => {
      const member = makeUser({ id: 'user_member' });
      prismaMock.user.findUnique.mockResolvedValue(member);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_open',
        organizerId: 'user_org',
        status: 'OPEN',
      });

      const res = await app.inject({
        method: 'DELETE',
        url: '/api/groups/grp_open',
        headers: authHeaders(member),
      });

      expect(res.statusCode).toBe(403);
      expect(res.json<ErrorBody>().error.code).toBe('FORBIDDEN');
      expect(prismaMock.group.delete).not.toHaveBeenCalled();
    });

    it('DELETE /api/groups/:id rejects DRAWN group with 400 GROUP_CLOSED even for organizer', async () => {
      const organizer = makeUser({ id: 'user_org' });
      prismaMock.user.findUnique.mockResolvedValue(organizer);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_drawn',
        organizerId: 'user_org',
        status: 'DRAWN',
      });

      const res = await app.inject({
        method: 'DELETE',
        url: '/api/groups/grp_drawn',
        headers: authHeaders(organizer),
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('GROUP_CLOSED');
      expect(prismaMock.group.delete).not.toHaveBeenCalled();
    });
  });

  describe('Wishlist & budget invariants', () => {
    it('PATCH /api/groups/:id/my-wishlist rejects needsDelivery: true with 400 DELIVERY_DISABLED when delivery is disabled', async () => {
      const user = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(user);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_1',
        groupId: 'grp_1',
        userId: user.id,
        group: {
          id: 'grp_1',
          budgetAmount: 15000,
          currency: 'KZT',
          allowAnonymousDelivery: false,
        },
        wishlist: {
          id: 'wl_1',
          memberId: 'mem_1',
          items: [],
        },
      });

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/groups/grp_1/my-wishlist',
        headers: authHeaders(user),
        payload: {
          needsDelivery: true,
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('DELIVERY_DISABLED');
      expect(prismaMock.wishlist.update).not.toHaveBeenCalled();
    });

    it('POST /api/groups/:id/my-wishlist/items sets fitsBudget to null on currency mismatch, and true/false when currencies match', async () => {
      const user = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(user);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_1',
        groupId: 'grp_1',
        userId: user.id,
        group: {
          id: 'grp_1',
          budgetAmount: 15000,
          currency: 'KZT',
          allowAnonymousDelivery: true,
        },
        wishlist: {
          id: 'wl_1',
          memberId: 'mem_1',
          items: [],
        },
      });

      prismaMock.wishlistItem.create.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'item_new',
          ...data,
        }),
      );

      // 1) USD item in KZT group -> fitsBudget: null
      const mismatchRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/my-wishlist/items',
        headers: authHeaders(user),
        payload: {
          title: 'Mechanical Keyboard',
          price: 50,
          currency: 'USD',
        },
      });

      expect(mismatchRes.statusCode).toBe(201);
      expect(mismatchRes.json<{ item: { fitsBudget: boolean | null } }>().item.fitsBudget).toBeNull();

      // 2) KZT item within budget -> fitsBudget: true
      const fitsRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/my-wishlist/items',
        headers: authHeaders(user),
        payload: {
          title: 'Board Game',
          price: 15000,
          currency: 'KZT',
        },
      });

      expect(fitsRes.statusCode).toBe(201);
      expect(fitsRes.json<{ item: { fitsBudget: boolean | null } }>().item.fitsBudget).toBe(true);

      // 3) KZT item over budget -> fitsBudget: false
      const overRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/my-wishlist/items',
        headers: authHeaders(user),
        payload: {
          title: 'Espresso Machine',
          price: 25000,
          currency: 'KZT',
        },
      });

      expect(overRes.statusCode).toBe(201);
      expect(overRes.json<{ item: { fitsBudget: boolean | null } }>().item.fitsBudget).toBe(false);
    });

    it('PATCH /api/groups/:id/my-wishlist/items/:itemId updates title/price and recalculates fitsBudget', async () => {
      const user = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(user);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_1',
        groupId: 'grp_1',
        userId: user.id,
        group: {
          id: 'grp_1',
          budgetAmount: 15000,
          currency: 'KZT',
          allowAnonymousDelivery: true,
        },
        wishlist: {
          id: 'wl_1',
          memberId: 'mem_1',
          items: [],
        },
      });

      prismaMock.wishlistItem.findUnique.mockResolvedValue({
        id: 'item_1',
        wishlistId: 'wl_1',
        title: 'Coffee Beans',
        comment: null,
        url: null,
        imageUrl: null,
        price: 8000,
        currency: 'KZT',
        marketplace: null,
        fitsBudget: true,
        wishlist: { memberId: 'mem_1' },
      });

      prismaMock.wishlistItem.update.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'item_1',
          wishlistId: 'wl_1',
          ...data,
        }),
      );

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/groups/grp_1/my-wishlist/items/item_1',
        headers: authHeaders(user),
        payload: {
          title: 'Specialty Coffee Set',
          price: 22000,
        },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        item: { title: string; price: number; currency: string; fitsBudget: boolean | null };
      }>();
      expect(body.item.title).toBe('Specialty Coffee Set');
      expect(body.item.price).toBe(22000);
      expect(body.item.fitsBudget).toBe(false);
    });
  });

  describe('Delivery state machine invariants', () => {
    it('PATCH /api/groups/:id/my-assignment/delivery rejects DELIVERY_DISABLED, INVALID_DELIVERY_TRANSITION, and ALREADY_RECEIVED', async () => {
      const giver = makeUser({ id: 'user_giver' });
      prismaMock.user.findUnique.mockResolvedValue(giver);

      // 1) Anonymous delivery disabled -> 400 DELIVERY_DISABLED
      prismaMock.groupMember.findUnique.mockResolvedValueOnce({
        id: 'mem_giver',
        groupId: 'grp_1',
        userId: giver.id,
        group: { id: 'grp_1', title: 'Team', allowAnonymousDelivery: false },
      });

      const disabledRes = await app.inject({
        method: 'PATCH',
        url: '/api/groups/grp_1/my-assignment/delivery',
        headers: authHeaders(giver),
        payload: { deliveryStatus: 'SHIPPED' },
      });

      expect(disabledRes.statusCode).toBe(400);
      expect(disabledRes.json<ErrorBody>().error.code).toBe('DELIVERY_DISABLED');

      // 2) Giver attempting DELIVERED -> 400 INVALID_DELIVERY_TRANSITION
      prismaMock.groupMember.findUnique.mockResolvedValueOnce({
        id: 'mem_giver',
        groupId: 'grp_1',
        userId: giver.id,
        group: { id: 'grp_1', title: 'Team', allowAnonymousDelivery: true },
      });
      prismaMock.assignment.findUnique.mockResolvedValueOnce({
        id: 'asgn_1',
        giverMemberId: 'mem_giver',
        giftBought: true,
        giftBoughtAt: new Date(),
        giftReceived: false,
        deliveryStatus: 'READY_FOR_PICKUP',
        receiverMember: { userId: 'user_recv' },
      });

      const invalidTransitionRes = await app.inject({
        method: 'PATCH',
        url: '/api/groups/grp_1/my-assignment/delivery',
        headers: authHeaders(giver),
        payload: { deliveryStatus: 'DELIVERED' },
      });

      expect(invalidTransitionRes.statusCode).toBe(400);
      expect(invalidTransitionRes.json<ErrorBody>().error.code).toBe('INVALID_DELIVERY_TRANSITION');

      // 3) Modifying delivery after recipient already confirmed receipt -> 400 ALREADY_RECEIVED
      prismaMock.groupMember.findUnique.mockResolvedValueOnce({
        id: 'mem_giver',
        groupId: 'grp_1',
        userId: giver.id,
        group: { id: 'grp_1', title: 'Team', allowAnonymousDelivery: true },
      });
      prismaMock.assignment.findUnique.mockResolvedValueOnce({
        id: 'asgn_1',
        giverMemberId: 'mem_giver',
        giftBought: true,
        giftBoughtAt: new Date(),
        giftReceived: true,
        deliveryStatus: 'DELIVERED',
        receiverMember: { userId: 'user_recv' },
      });

      const alreadyReceivedRes = await app.inject({
        method: 'PATCH',
        url: '/api/groups/grp_1/my-assignment/delivery',
        headers: authHeaders(giver),
        payload: { deliveryStatus: 'SHIPPED' },
      });

      expect(alreadyReceivedRes.statusCode).toBe(400);
      expect(alreadyReceivedRes.json<ErrorBody>().error.code).toBe('ALREADY_RECEIVED');
      expect(prismaMock.assignment.update).not.toHaveBeenCalled();
    });

    it('PATCH /api/groups/:id/my-assignment/bought rejects unsetting giftBought after giftReceived === true with 400 ALREADY_RECEIVED', async () => {
      const giver = makeUser({ id: 'user_giver' });
      prismaMock.user.findUnique.mockResolvedValue(giver);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_giver',
        groupId: 'grp_1',
        userId: giver.id,
        group: { id: 'grp_1', title: 'Team' },
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_1',
        giverMemberId: 'mem_giver',
        giftBought: true,
        giftBoughtAt: new Date(),
        giftReceived: true,
        receiverMember: { userId: 'user_recv' },
      });

      const res = await app.inject({
        method: 'PATCH',
        url: '/api/groups/grp_1/my-assignment/bought',
        headers: authHeaders(giver),
        payload: { value: false },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('ALREADY_RECEIVED');
      expect(prismaMock.assignment.update).not.toHaveBeenCalled();
    });
  });

  describe('Anonymous chat read receipt', () => {
    it('POST /api/groups/:id/chat/recipient/read marks incoming receiver messages read and returns markedRead count', async () => {
      const giver = makeUser({ id: 'user_giver' });
      prismaMock.user.findUnique.mockResolvedValue(giver);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_giver',
        groupId: 'grp_1',
        userId: giver.id,
      });
      prismaMock.assignment.findUnique.mockResolvedValue({ id: 'asgn_chat_1' });
      prismaMock.anonymousMessage.updateMany.mockResolvedValue({ count: 3 });

      const res = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/chat/recipient/read',
        headers: authHeaders(giver),
      });

      expect(res.statusCode).toBe(200);
      expect(res.json<{ ok: boolean; markedRead: number }>()).toEqual({
        ok: true,
        markedRead: 3,
      });
      expect(prismaMock.anonymousMessage.updateMany).toHaveBeenCalledWith({
        where: {
          assignmentId: 'asgn_chat_1',
          senderRole: 'RECEIVER',
          readByOther: false,
        },
        data: { readByOther: true },
      });
    });
  });

  describe('Reveal circular chain ordering', () => {
    it('GET /api/groups/:id/reveal orders pairs as a connected circular chain A -> B -> C -> A even when DB returns rows out of order', async () => {
      const userA = makeUser({ id: 'user_a', displayName: 'Alice' });
      prismaMock.user.findUnique.mockResolvedValue(userA);

      // Intentionally shuffled DB order: C->A, A->B, B->C
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_revealed',
        title: 'Holiday Party',
        status: 'REVEALED',
        organizerId: 'user_a',
        members: [
          { id: 'mem_a', userId: 'user_a' },
          { id: 'mem_b', userId: 'user_b' },
          { id: 'mem_c', userId: 'user_c' },
        ],
        assignments: [
          {
            id: 'asgn_ca',
            giverMemberId: 'mem_c',
            receiverMemberId: 'mem_a',
            giverMember: { user: { id: 'user_c', displayName: 'Charlie', avatarUrl: '⛄' } },
            receiverMember: { user: { id: 'user_a', displayName: 'Alice', avatarUrl: '🎅' } },
            thankYouText: 'Thanks Charlie!',
            thankYouPhotoUrl: null,
          },
          {
            id: 'asgn_ab',
            giverMemberId: 'mem_a',
            receiverMemberId: 'mem_b',
            giverMember: { user: { id: 'user_a', displayName: 'Alice', avatarUrl: '🎅' } },
            receiverMember: { user: { id: 'user_b', displayName: 'Bob', avatarUrl: '🦊' } },
            thankYouText: null,
            thankYouPhotoUrl: null,
          },
          {
            id: 'asgn_bc',
            giverMemberId: 'mem_b',
            receiverMemberId: 'mem_c',
            giverMember: { user: { id: 'user_b', displayName: 'Bob', avatarUrl: '🦊' } },
            receiverMember: { user: { id: 'user_c', displayName: 'Charlie', avatarUrl: '⛄' } },
            thankYouText: null,
            thankYouPhotoUrl: null,
          },
        ],
      });

      const res = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_revealed/reveal',
        headers: authHeaders(userA),
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        mySanta: { displayName: string; isMe: boolean } | null;
        pairs: Array<{
          id: string;
          giver: { displayName: string; isMe: boolean };
          receiver: { displayName: string; isMe: boolean };
        }>;
      }>();

      // Must start with Alice (current user) and follow connected cycle A -> B -> C -> A
      expect(body.pairs.map((p) => `${p.giver.displayName} -> ${p.receiver.displayName}`)).toEqual([
        'Alice -> Bob',
        'Bob -> Charlie',
        'Charlie -> Alice',
      ]);
      expect(body.mySanta?.displayName).toBe('Charlie');
    });
  });

  describe('AI Gift Ideas fallback', () => {
    it('POST /api/groups/:id/ai-gift-ideas returns fallback ideas with kaspiSearchUrl, wbSearchUrl, and ozonSearchUrl', async () => {
      const originalDeepSeekKey = env.DEEPSEEK_API_KEY;
      env.DEEPSEEK_API_KEY = '';

      try {
        const giver = makeUser({ id: 'user_giver', locale: 'ru' });
        prismaMock.user.findUnique.mockResolvedValue(giver);
        prismaMock.groupMember.findUnique.mockResolvedValue({
          id: 'mem_giver',
          groupId: 'grp_1',
          userId: giver.id,
          group: {
            id: 'grp_1',
            budgetAmount: 15000,
            currency: 'KZT',
          },
        });
        prismaMock.assignment.findUnique.mockResolvedValue({
          id: 'asgn_1',
          giverMemberId: 'mem_giver',
          receiverMember: {
            user: { displayName: 'Тимур' },
            wishlist: {
              antiWishlist: null,
              sizes: null,
              notes: 'Люблю настольные игры',
              items: [{ title: 'Каркассон', comment: null, price: 12000, currency: 'KZT' }],
            },
          },
        });

        const res = await app.inject({
          method: 'POST',
          url: '/api/groups/grp_1/ai-gift-ideas',
          headers: authHeaders(giver),
        });

        expect(res.statusCode).toBe(200);
        const body = res.json<{
          ideas: Array<{
            title: string;
            approxPrice: string;
            reason: string;
            kaspiSearchUrl: string;
            wbSearchUrl: string;
            ozonSearchUrl: string;
          }>;
        }>();

        expect(body.ideas.length).toBeGreaterThanOrEqual(3);
        for (const idea of body.ideas) {
          expect(idea.title.length).toBeGreaterThan(0);
          expect(idea.kaspiSearchUrl).toMatch(/^https:\/\/kaspi\.kz\/shop\/search\/\?text=/);
          expect(idea.wbSearchUrl).toMatch(
            /^https:\/\/www\.wildberries\.ru\/catalog\/0\/search\.aspx\?search=/,
          );
          expect(idea.ozonSearchUrl).toMatch(/^https:\/\/www\.ozon\.ru\/search\/\?text=/);
        }
      } finally {
        env.DEEPSEEK_API_KEY = originalDeepSeekKey;
      }
    });
  });

  describe('Profile avatar magic-byte validation', () => {
    it('POST /api/me/avatar rejects spoofed non-image bytes with 400 INVALID_FILE_TYPE', async () => {
      const user = makeUser({ id: 'user_avatar' });
      prismaMock.user.findUnique.mockResolvedValue(user);

      const boundary = '----MysteryClausAvatarBoundary';
      const multipartBody = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="avatar"; filename="evil.png"',
        'Content-Type: image/png',
        '',
        '<html><script>alert("spoofed")</script></html>',
        `--${boundary}--`,
        '',
      ].join('\r\n');

      const res = await app.inject({
        method: 'POST',
        url: '/api/me/avatar',
        headers: {
          ...authHeaders(user),
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload: multipartBody,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('INVALID_FILE_TYPE');
      expect(prismaMock.user.update).not.toHaveBeenCalled();
    });
  });

  describe('Scheduler background jobs', () => {
    beforeEach(async () => {
      await stopScheduler();
      cronMock.resetCallback();
      cronMock.schedule.mockClear();
      cronMock.stop.mockClear();
    });

    it('skips tick cleanly when PostgreSQL advisory lock is not acquired', async () => {
      prismaMock.$queryRaw.mockResolvedValueOnce([{ acquired: false }]);

      startScheduler();
      const tick = cronMock.getCallback();
      expect(tick).toBeTypeOf('function');

      tick?.();
      await stopScheduler();

      expect(prismaMock.group.findMany).not.toHaveBeenCalled();
      expect(prismaMock.telegramAuthToken.deleteMany).not.toHaveBeenCalled();
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('runs auto-draw failure notice (<3 members), auto-reveal, 3d/1d reminders, and token cleanup under transaction-scoped advisory lock', async () => {
      prismaMock.$queryRaw.mockResolvedValueOnce([{ acquired: true }]);

      // 1) dueGroups (OPEN, drawAt <= now): 1 group with <3 members, 1 eligible group with 3 members
      // 2) dueReveals (DRAWN, eventDate <= now): 1 group
      // 3) groupsFor3d: 1 group
      // 4) groupsFor1d: 1 group
      prismaMock.group.findMany
        .mockResolvedValueOnce([
          {
            id: 'grp_small',
            title: 'Small Team',
            organizerId: 'org_small',
            drawFailureNotifiedAt: null,
            _count: { members: 2 },
          },
          {
            id: 'grp_ready',
            title: 'Ready Team',
            organizerId: 'org_ready',
            drawFailureNotifiedAt: null,
            _count: { members: 4 },
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'grp_reveal_due',
            title: 'Reveal Party',
            eventDate: new Date(Date.now() - 60_000),
            members: [{ userId: 'u_rev_1' }, { userId: 'u_rev_2' }],
            assignments: [
              {
                id: 'asg_rev_1',
                giftReceived: true,
                giftBought: true,
                giverMember: { userId: 'u_rev_1' },
                receiverMember: { userId: 'u_rev_2' },
              },
              {
                id: 'asg_rev_2',
                giftReceived: true,
                giftBought: true,
                giverMember: { userId: 'u_rev_2' },
                receiverMember: { userId: 'u_rev_1' },
              },
            ],
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'grp_3d',
            title: 'Three Days Group',
            members: [{ userId: 'u_3d_1' }],
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'grp_1d',
            title: 'One Day Group',
            members: [{ userId: 'u_1d_1' }],
          },
        ]);

      prismaMock.group.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.telegramAuthToken.deleteMany.mockResolvedValue({ count: 2 });

      startScheduler();
      const tick = cronMock.getCallback();
      expect(tick).toBeTypeOf('function');

      tick?.();
      // stopScheduler awaits the in-flight tick promise cleanly
      await stopScheduler();

      // Eligible group triggered auto-draw
      expect(executeGroupDrawMock).toHaveBeenCalledWith('grp_ready', { isScheduled: true });

      // Organizer notified about <3 members, 2 members notified of auto-reveal, 1 for 3d, 1 for 1d
      expect(notifyUserMock).toHaveBeenCalledTimes(5);
      const notifiedUserIds = notifyUserMock.mock.calls.map((call) => call[0]);
      expect(notifiedUserIds).toEqual(['org_small', 'u_rev_1', 'u_rev_2', 'u_3d_1', 'u_1d_1']);

      // Verify payload builders produce proper notification types
      const firstPayload = notifyUserMock.mock.calls[0][1]('ru') as { type: string };
      expect(firstPayload.type).toBe('DRAW_FAILED');

      const revealPayload = notifyUserMock.mock.calls[1][1]('en') as { type: string };
      expect(revealPayload.type).toBe('REVEAL_AVAILABLE');

      const reminder3dPayload = notifyUserMock.mock.calls[3][1]('kk') as { type: string };
      expect(reminder3dPayload.type).toBe('EVENT_REMINDER');

      // Expired Telegram tokens pruned
      expect(prismaMock.telegramAuthToken.deleteMany).toHaveBeenCalledTimes(1);

      // Transaction-scoped advisory lock acquired once (auto-released on commit, no session unlock)
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      expect(String(prismaMock.$queryRaw.mock.calls[0][0])).toContain('pg_try_advisory_xact_lock');
    });
  });
});
