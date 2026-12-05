import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { User } from '@prisma/client';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
  },
  group: {
    findUnique: vi.fn(),
  },
  groupMember: {
    findUnique: vi.fn(),
  },
  assignment: {
    findUnique: vi.fn(),
  },
  anonymousMessage: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: prismaMock,
}));

vi.mock('../modules/notifications/notifications.service.js', () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
  setNotificationLogger: vi.fn(),
  closeMailer: vi.fn(),
  escapeHtml: (v: string) => v,
}));

import { buildApp } from '../server.js';
import { signSessionToken } from '../modules/auth/auth.utils.js';
import { serializeGroupForMember } from '../modules/groups/groups.routes.js';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user_org',
    email: 'organizer@example.com',
    passwordHash: '$2a$10$hash',
    telegramId: null,
    telegramUsername: null,
    telegramChatId: null,
    displayName: 'Организатор',
    avatarUrl: '🎅',
    locale: 'ru',
    isDeleted: false,
    tokenVersion: 0,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('Group serialization anonymity guarantees', () => {
  it('never leaks assignment pairs or receiver IDs even to the organizer', () => {
    const mockGroup = {
      id: 'grp_1',
      title: 'Office Santa 2026',
      inviteCode: 'MC-9K3PQ',
      budgetAmount: 15000,
      currency: 'KZT',
      drawAt: new Date('2026-12-20T12:00:00Z'),
      eventDate: new Date('2026-12-28T12:00:00Z'),
      allowAnonymousDelivery: true,
      status: 'DRAWN',
      organizerId: 'user_org',
      createdAt: new Date('2026-12-05T00:00:00Z'),
      members: [
        {
          id: 'mem_1',
          userId: 'user_org',
          joinedAt: new Date(),
          user: { displayName: 'Организатор', avatarUrl: '🎅' },
          wishlist: { antiWishlist: null, sizes: null, notes: null, items: [{ id: 'w1' }] },
          givenAssignment: { giftBought: true },
          receivedAssignment: { giftReceived: false },
        },
        {
          id: 'mem_2',
          userId: 'user_2',
          joinedAt: new Date(),
          user: { displayName: 'Алия', avatarUrl: '🦊' },
          wishlist: { antiWishlist: 'Никаких кружек', sizes: null, notes: null, items: [] },
          givenAssignment: { giftBought: false },
          receivedAssignment: { giftReceived: true },
        },
        {
          id: 'mem_3',
          userId: 'user_3',
          joinedAt: new Date(),
          user: { displayName: 'Тимур', avatarUrl: '⛄' },
          wishlist: null,
          givenAssignment: { giftBought: true },
          receivedAssignment: { giftReceived: false },
        },
      ],
    };

    const payload = serializeGroupForMember(mockGroup, 'user_org');
    const serialized = JSON.stringify(payload);

    // Organizer flag, per-member progress & aggregate progress are accurate
    expect(payload.isOrganizer).toBe(true);
    expect(payload.progress).toEqual({ total: 3, bought: 2, received: 1 });
    expect(payload.members[0].hasBoughtGift).toBe(true);
    expect(payload.members[1].hasReceivedGift).toBe(true);

    // Strictly zero pairing keys exist anywhere in the API payload
    expect(serialized).not.toContain('receiverMemberId');
    expect(serialized).not.toContain('giverMemberId');
    expect(serialized).not.toContain('givenAssignment');
    expect(serialized).not.toContain('receivedAssignment');
    expect(serialized).not.toContain('assignmentId');

    // Non-organizer members do NOT receive per-member bought/received flags (prevents timing correlation)
    const memberPayload = serializeGroupForMember(mockGroup, 'user_2');
    expect(memberPayload.isOrganizer).toBe(false);
    expect(memberPayload.progress).toEqual({ total: 3, bought: 2, received: 1 });
    for (const m of memberPayload.members) {
      expect(m.hasBoughtGift).toBeUndefined();
      expect(m.hasReceivedGift).toBeUndefined();
    }
  });
});

describe('HTTP-level strict anonymity guarantees', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/groups/:id for organizer on DRAWN group exposes aggregate counts and independent flags, NEVER pairings', async () => {
    const organizer = makeUser({ id: 'user_org', displayName: 'Организатор' });
    prismaMock.user.findUnique.mockResolvedValue(organizer);
    prismaMock.group.findUnique.mockResolvedValue({
      id: 'grp_drawn',
      title: 'Secret Team',
      inviteCode: 'MC-ALPHA',
      budgetAmount: 20000,
      currency: 'KZT',
      drawAt: new Date('2026-12-15T12:00:00.000Z'),
      eventDate: new Date('2026-12-25T12:00:00.000Z'),
      allowAnonymousDelivery: true,
      status: 'DRAWN',
      organizerId: 'user_org',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      // Even if extra assignment metadata existed on DB rows, serializer must strip it
      assignments: [{ id: 'asgn_secret', giverMemberId: 'mem_2', receiverMemberId: 'mem_1' }],
      members: [
        {
          id: 'mem_1',
          userId: 'user_org',
          joinedAt: new Date('2026-12-01T01:00:00.000Z'),
          user: { displayName: 'Организатор', avatarUrl: '🎅' },
          wishlist: { antiWishlist: null, sizes: null, notes: null, items: [{ id: 'item_1' }] },
          givenAssignment: { giftBought: true, receiverMemberId: 'mem_2' },
          receivedAssignment: { giftReceived: false, giverMemberId: 'mem_3' },
        },
        {
          id: 'mem_2',
          userId: 'user_2',
          joinedAt: new Date('2026-12-01T02:00:00.000Z'),
          user: { displayName: 'Алия', avatarUrl: '🦊' },
          wishlist: null,
          givenAssignment: { giftBought: false, receiverMemberId: 'mem_3' },
          receivedAssignment: { giftReceived: true, giverMemberId: 'mem_1' },
        },
        {
          id: 'mem_3',
          userId: 'user_3',
          joinedAt: new Date('2026-12-01T03:00:00.000Z'),
          user: { displayName: 'Тимур', avatarUrl: '⛄' },
          wishlist: null,
          givenAssignment: { giftBought: true, receiverMemberId: 'mem_1' },
          receivedAssignment: { giftReceived: false, giverMemberId: 'mem_2' },
        },
      ],
    });

    const token = signSessionToken(organizer.id, organizer.tokenVersion);
    const res = await app.inject({
      method: 'GET',
      url: '/api/groups/grp_drawn',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const rawBody = res.body;
    const body = res.json<{
      group: {
        isOrganizer: boolean;
        progress: { total: number; bought: number; received: number };
        members: Array<{
          id: string;
          hasBoughtGift?: boolean;
          hasReceivedGift?: boolean;
        }>;
      };
    }>();

    expect(body.group.isOrganizer).toBe(true);
    expect(body.group.progress).toEqual({ total: 3, bought: 2, received: 1 });
    expect(body.group.members[0].hasBoughtGift).toBe(true);
    expect(body.group.members[0].hasReceivedGift).toBe(false);
    expect(body.group.members[1].hasBoughtGift).toBe(false);
    expect(body.group.members[1].hasReceivedGift).toBe(true);

    expect(rawBody).not.toContain('giverMemberId');
    expect(rawBody).not.toContain('receiverMemberId');
    expect(rawBody).not.toContain('assignments');
    expect(rawBody).not.toContain('asgn_secret');
  });

  it('GET /api/groups/:id/my-incoming NEVER leaks giver displayName, email, userId, or giverMemberId', async () => {
    const receiver = makeUser({ id: 'user_recv', displayName: 'Алия', email: 'aliya@example.com' });
    prismaMock.user.findUnique.mockResolvedValue(receiver);
    prismaMock.groupMember.findUnique.mockResolvedValue({
      id: 'mem_recv',
      groupId: 'grp_1',
      userId: receiver.id,
    });
    prismaMock.assignment.findUnique.mockResolvedValue({
      id: 'asgn_1',
      groupId: 'grp_1',
      giverMemberId: 'mem_secret_santa',
      receiverMemberId: 'mem_recv',
      giftBought: true,
      giftBoughtAt: new Date('2026-12-18T10:00:00.000Z'),
      giftReceived: false,
      giftReceivedAt: null,
      deliveryStatus: 'SHIPPED',
      deliveryCarrier: 'Kaspi Postomat',
      trackingCode: 'KP-777888',
      deliveryNote: 'Ячейка на 1 этаже',
      thankYouText: null,
      thankYouPhotoUrl: null,
      giverMember: {
        id: 'mem_secret_santa',
        userId: 'user_secret_santa_id',
        user: {
          displayName: 'Тайный Даритель Арман',
          email: 'arman.secret@example.com',
        },
      },
    });

    const token = signSessionToken(receiver.id, receiver.tokenVersion);
    const res = await app.inject({
      method: 'GET',
      url: '/api/groups/grp_1/my-incoming',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const rawBody = res.body;
    const body = res.json<{ incoming: Record<string, unknown> }>();

    expect(body.incoming.giftBought).toBe(true);
    expect(body.incoming.deliveryStatus).toBe('SHIPPED');
    expect(body.incoming.trackingCode).toBe('KP-777888');

    expect(rawBody).not.toContain('Тайный Даритель Арман');
    expect(rawBody).not.toContain('arman.secret@example.com');
    expect(rawBody).not.toContain('user_secret_santa_id');
    expect(rawBody).not.toContain('mem_secret_santa');
    expect(rawBody).not.toContain('giverMemberId');
    expect(rawBody).not.toContain('giverMember');
  });

  it('GET /api/groups/:id/chat/santa returns localized Secret Santa peer and NEVER leaks giver identity', async () => {
    const cases: Array<{ locale: string; expectedPeerName: string }> = [
      { locale: 'ru', expectedPeerName: 'Тайный Санта' },
      { locale: 'en', expectedPeerName: 'Secret Santa' },
      { locale: 'kk', expectedPeerName: 'Құпия Аяз Ата' },
    ];

    for (const { locale, expectedPeerName } of cases) {
      vi.clearAllMocks();

      const receiver = makeUser({ id: 'user_recv', locale });
      prismaMock.user.findUnique.mockResolvedValue(receiver);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_recv',
        groupId: 'grp_1',
        userId: receiver.id,
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_chat_1',
        giverMemberId: 'mem_hidden_santa',
        giverMember: {
          userId: 'user_hidden_santa',
          user: { displayName: 'Скрытый Тимур', email: 'timur@example.com' },
        },
      });
      prismaMock.anonymousMessage.findMany.mockResolvedValue([
        {
          id: 'msg_1',
          assignmentId: 'asgn_chat_1',
          senderRole: 'GIVER',
          text: 'Какой цвет тебе больше нравится?',
          readByOther: false,
          createdAt: new Date('2026-12-19T12:00:00.000Z'),
        },
      ]);
      prismaMock.anonymousMessage.updateMany.mockResolvedValue({ count: 1 });

      const token = signSessionToken(receiver.id, receiver.tokenVersion);
      const res = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/chat/santa',
        headers: { authorization: `Bearer ${token}` },
      });

      expect(res.statusCode).toBe(200);
      const rawBody = res.body;
      const body = res.json<{
        channel: string;
        peer: { displayName: string; avatarUrl: string | null; isAnonymous: boolean };
        messages: Array<{ id: string; isMine: boolean; senderRole: string; text: string }>;
      }>();

      expect(body.channel).toBe('santa');
      expect(body.peer).toEqual({
        displayName: expectedPeerName,
        avatarUrl: '🎅',
        isAnonymous: true,
      });
      expect(body.messages).toHaveLength(1);
      expect(body.messages[0].isMine).toBe(false);

      expect(rawBody).not.toContain('Скрытый Тимур');
      expect(rawBody).not.toContain('timur@example.com');
      expect(rawBody).not.toContain('mem_hidden_santa');
      expect(rawBody).not.toContain('user_hidden_santa');
      expect(rawBody).not.toContain('giverMember');
    }
  });

  it('GET /api/groups/:id/reveal returns 403 NOT_REVEALED when group status is DRAWN even for the organizer', async () => {
    const organizer = makeUser({ id: 'user_org', displayName: 'Организатор' });
    prismaMock.user.findUnique.mockResolvedValue(organizer);
    prismaMock.group.findUnique.mockResolvedValue({
      id: 'grp_drawn',
      title: 'Office Santa',
      status: 'DRAWN',
      organizerId: organizer.id,
      members: [
        { id: 'mem_1', userId: organizer.id },
        { id: 'mem_2', userId: 'user_2' },
        { id: 'mem_3', userId: 'user_3' },
      ],
      assignments: [
        {
          id: 'asgn_1',
          giverMemberId: 'mem_2',
          receiverMemberId: 'mem_1',
          giverMember: { user: { id: 'user_2', displayName: 'Алия', avatarUrl: '🦊' } },
          receiverMember: { user: { id: organizer.id, displayName: 'Организатор', avatarUrl: '🎅' } },
          thankYouText: null,
          thankYouPhotoUrl: null,
        },
      ],
    });

    const token = signSessionToken(organizer.id, organizer.tokenVersion);
    const res = await app.inject({
      method: 'GET',
      url: '/api/groups/grp_drawn/reveal',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(403);
    const body = res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe('NOT_REVEALED');
    expect(res.body).not.toContain('Алия');
    expect(res.body).not.toContain('pairs');
  });

  it('GET /api/groups/:id/my-assignment strips all PVZ fields when group.allowAnonymousDelivery === false', async () => {
    const giver = makeUser({ id: 'user_giver', displayName: 'Даритель' });
    prismaMock.user.findUnique.mockResolvedValue(giver);
    prismaMock.groupMember.findUnique.mockResolvedValue({
      id: 'mem_giver',
      groupId: 'grp_no_delivery',
      userId: giver.id,
      group: { allowAnonymousDelivery: false },
    });
    prismaMock.assignment.findUnique.mockResolvedValue({
      id: 'asgn_1',
      giverMemberId: 'mem_giver',
      receiverMemberId: 'mem_recv',
      giftBought: false,
      giftBoughtAt: null,
      giftReceived: false,
      deliveryStatus: 'NONE',
      deliveryCarrier: null,
      trackingCode: null,
      deliveryNote: null,
      receiverMember: {
        id: 'mem_recv',
        user: { displayName: 'Получатель', avatarUrl: '🦊' },
        wishlist: {
          antiWishlist: 'Никаких сладостей',
          sizes: 'M',
          notes: 'Люблю книги',
          needsDelivery: true,
          deliveryCity: 'Алматы',
          deliveryProvider: 'kaspi_postomat',
          pickupPointAddress: 'ул. Абая 10, Постомат #42',
          pickupPointNote: 'Звонить в домофон 123',
          items: [],
        },
      },
    });

    const token = signSessionToken(giver.id, giver.tokenVersion);
    const res = await app.inject({
      method: 'GET',
      url: '/api/groups/grp_no_delivery/my-assignment',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      assignment: {
        receiver: {
          displayName: string;
          wishlist: {
            antiWishlist: string | null;
            sizes: string | null;
            notes: string | null;
            needsDelivery: boolean;
            deliveryCity: string | null;
            deliveryProvider: string | null;
            pickupPointAddress: string | null;
            pickupPointNote: string | null;
          };
        };
      };
    }>();

    const wishlist = body.assignment.receiver.wishlist;
    expect(wishlist.antiWishlist).toBe('Никаких сладостей');
    expect(wishlist.sizes).toBe('M');
    expect(wishlist.notes).toBe('Люблю книги');

    // Strictly scrubbed when anonymous delivery is disabled
    expect(wishlist.needsDelivery).toBe(false);
    expect(wishlist.deliveryCity).toBeNull();
    expect(wishlist.deliveryProvider).toBeNull();
    expect(wishlist.pickupPointAddress).toBeNull();
    expect(wishlist.pickupPointNote).toBeNull();
    expect(res.body).not.toContain('Алматы');
    expect(res.body).not.toContain('Постомат #42');
    expect(res.body).not.toContain('домофон 123');
  });
});
