import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { User } from '@prisma/client';

const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  user: {
    findUnique: vi.fn(),
  },
  group: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  groupMember: {
    findUnique: vi.fn(),
  },
  assignment: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  santaGuess: {
    findMany: vi.fn(),
    create: vi.fn(),
  },
  detectiveSuspectMark: {
    findMany: vi.fn(),
    upsert: vi.fn(),
  },
  detectiveMiniGameProgress: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
  },
  detectiveVibeProfile: {
    upsert: vi.fn(),
    update: vi.fn(),
  },
  anonymousMessage: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: prismaMock,
}));

vi.mock('../modules/notifications/notifications.service.js', () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
  setNotificationLogger: vi.fn(),
  closeMailer: vi.fn(),
  escapeHtml: (value: string) => value,
}));

import { buildApp } from '../server.js';
import { signSessionToken } from '../modules/auth/auth.utils.js';

interface ErrorBody {
  error: {
    code: string;
    message: string;
  };
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user_me',
    email: 'me@example.com',
    passwordHash: '$2a$10$hash',
    telegramId: null,
    telegramUsername: null,
    telegramChatId: null,
    displayName: 'Алия',
    avatarUrl: '🦊',
    locale: 'ru',
    isDeleted: false,
    tokenVersion: 0,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function authHeaders(user: Pick<User, 'id' | 'tokenVersion'>) {
  const token = signSessionToken(user.id, user.tokenVersion);
  return { authorization: `Bearer ${token}` };
}

function makeGroupMembers(count = 5) {
  const presets = [
    { id: 'mem_me', userId: 'user_me', displayName: 'Алия', avatarUrl: '🦊' },
    { id: 'mem_santa', userId: 'user_santa', displayName: 'Тимур', avatarUrl: '⛄' },
    { id: 'mem_inn1', userId: 'user_inn1', displayName: 'Данияр', avatarUrl: '🎅' },
    { id: 'mem_inn2', userId: 'user_inn2', displayName: 'Мадина', avatarUrl: '🎄' },
    { id: 'mem_inn3', userId: 'user_inn3', displayName: 'Арман', avatarUrl: '🦌' },
  ];
  return presets.slice(0, count).map((p, idx) => ({
    id: p.id,
    groupId: 'grp_1',
    userId: p.userId,
    joinedAt: new Date(`2026-12-01T0${idx + 1}:00:00.000Z`),
    user: { id: p.userId, displayName: p.displayName, avatarUrl: p.avatarUrl },
  }));
}

describe('Detective Mini-Games, Staggered Unlocks, Suspect Board, Free Santa Chat & Gift-Received Locks', () => {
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
    prismaMock.$executeRaw.mockResolvedValue(1);
    prismaMock.assignment.findMany.mockResolvedValue([
      { giftReceived: false },
      { giftReceived: false },
    ]);
    prismaMock.$transaction.mockImplementation(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: typeof prismaMock) => Promise<unknown>)(prismaMock);
      }
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return arg;
    });
  });

  describe('1. Staggered mini-game unlocks', () => {
    it('unlocks MEMORY immediately after draw while locking SAFE_LOCK (+24h) and VIBE_QUIZ (+48h) when cooldown=48h', async () => {
      const me = makeUser();
      const recentDraw = new Date(Date.now() - 10 * 60 * 1000); // 10 minutes ago
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_1',
        title: 'Office Santa',
        status: 'DRAWN',
        organizerId: 'user_inn1',
        guessAttemptsLimit: 3,
        guessUnlockDelayHours: 48,
        guessCooldownHours: 48,
        members: makeGroupMembers(5),
        detectiveRounds: [],
      });
      prismaMock.assignment.findUnique
        .mockResolvedValueOnce({
          id: 'asgn_in',
          groupId: 'grp_1',
          giverMemberId: 'mem_santa',
          receiverMemberId: 'mem_me',
          createdAt: recentDraw,
          giverMember: { user: { displayName: 'Тимур', avatarUrl: '⛄' } },
          detectiveClues: [],
          miniGameProgresses: [],
          vibeProfile: null,
        })
        .mockResolvedValueOnce({
          id: 'asgn_out',
          groupId: 'grp_1',
          giverMemberId: 'mem_me',
          receiverMemberId: 'mem_inn1',
          createdAt: recentDraw,
          detectiveClues: [],
          vibeProfile: null,
        });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);
      prismaMock.detectiveSuspectMark.findMany.mockResolvedValue([]);
      prismaMock.anonymousMessage.count.mockResolvedValue(0);

      const res = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/detective',
        headers: authHeaders(me),
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        miniGames: Array<{
          gameType: string;
          isUnlocked: boolean;
          unlockAt: string | null;
          completed: boolean;
        }>;
      }>();

      const byType = new Map(body.miniGames.map((g) => [g.gameType, g]));
      expect(byType.get('MEMORY')?.isUnlocked).toBe(true);
      expect(byType.get('MEMORY')?.unlockAt).toBeNull();

      expect(byType.get('SAFE_LOCK')?.isUnlocked).toBe(false);
      expect(byType.get('SAFE_LOCK')?.unlockAt).toBe(
        new Date(recentDraw.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      );

      expect(byType.get('VIBE_QUIZ')?.isUnlocked).toBe(false);
      expect(byType.get('VIBE_QUIZ')?.unlockAt).toBe(
        new Date(recentDraw.getTime() + 48 * 60 * 60 * 1000).toISOString(),
      );
    });

    it('rejects direct POST /detective/minigames/complete for SAFE_LOCK with 400 when draw is recent & cooldown=48h', async () => {
      const me = makeUser();
      const recentDraw = new Date(Date.now() - 30 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          id: 'grp_1',
          status: 'DRAWN',
          guessCooldownHours: 48,
          members: makeGroupMembers(5),
        },
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_in',
        giverMemberId: 'mem_santa',
        receiverMemberId: 'mem_me',
        createdAt: recentDraw,
        giverMember: { user: { displayName: 'Тимур' } },
        miniGameProgresses: [],
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/detective/minigames/complete',
        headers: authHeaders(me),
        payload: { gameType: 'SAFE_LOCK' },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('VALIDATION_ERROR');
      expect(prismaMock.detectiveMiniGameProgress.upsert).not.toHaveBeenCalled();
    });

    it('unlocks all three mini-games immediately when guessCooldownHours === 0', async () => {
      const me = makeUser();
      const recentDraw = new Date(Date.now() - 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_1',
        title: 'Fast Santa',
        status: 'DRAWN',
        organizerId: 'user_inn1',
        guessAttemptsLimit: 3,
        guessUnlockDelayHours: 0,
        guessCooldownHours: 0,
        members: makeGroupMembers(5),
        detectiveRounds: [],
      });
      prismaMock.assignment.findUnique
        .mockResolvedValueOnce({
          id: 'asgn_in',
          groupId: 'grp_1',
          giverMemberId: 'mem_santa',
          receiverMemberId: 'mem_me',
          createdAt: recentDraw,
          giverMember: { user: { displayName: 'Тимур', avatarUrl: '⛄' } },
          detectiveClues: [],
          miniGameProgresses: [],
          vibeProfile: null,
        })
        .mockResolvedValueOnce({
          id: 'asgn_out',
          groupId: 'grp_1',
          giverMemberId: 'mem_me',
          receiverMemberId: 'mem_inn1',
          createdAt: recentDraw,
          detectiveClues: [],
          vibeProfile: null,
        });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);
      prismaMock.detectiveSuspectMark.findMany.mockResolvedValue([]);
      prismaMock.anonymousMessage.count.mockResolvedValue(0);

      const res = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/detective',
        headers: authHeaders(me),
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        miniGames: Array<{ gameType: string; isUnlocked: boolean; unlockAt: string | null }>;
      }>();

      expect(body.miniGames).toHaveLength(3);
      for (const game of body.miniGames) {
        expect(game.isUnlocked).toBe(true);
        expect(game.unlockAt).toBeNull();
      }
    });
  });

  describe('2. Soft clues & anti-spoiler invariants', () => {
    it('MEMORY returns parity + vowel/consonant ratio clue and NEVER leaks Santa displayName or IDs', async () => {
      const me = makeUser({ locale: 'ru' });
      const recentDraw = new Date(Date.now() - 5 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          id: 'grp_1',
          status: 'DRAWN',
          guessCooldownHours: 48,
          members: makeGroupMembers(5),
        },
      });
      // "Тимур" = 5 letters (odd / нечётное), 2 vowels (и, у), 3 consonants (т, м, р) -> consonants > vowels
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_in',
        giverMemberId: 'mem_santa',
        receiverMemberId: 'mem_me',
        createdAt: recentDraw,
        giverMember: { user: { displayName: 'Тимур' } },
        miniGameProgresses: [],
      });
      prismaMock.detectiveMiniGameProgress.upsert.mockImplementation(
        async ({ create }: { create: Record<string, unknown> }) => ({
          id: 'prog_mem',
          ...create,
        }),
      );

      const res = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/detective/minigames/complete',
        headers: authHeaders(me),
        payload: { gameType: 'MEMORY' },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        gameType: string;
        completed: boolean;
        rewardText: string;
        alibiMemberId: string | null;
        scratched: boolean;
      }>();

      expect(body.gameType).toBe('MEMORY');
      expect(body.completed).toBe(true);
      expect(body.alibiMemberId).toBeNull();
      expect(body.scratched).toBe(false);
      expect(body.rewardText).toContain('нечётное');
      expect(body.rewardText).toContain('согласных больше, чем гласных');

      // Anti-spoiler: Santa's name & IDs must NEVER appear in the response
      expect(res.body).not.toContain('Тимур');
      expect(res.body).not.toContain('mem_santa');
      expect(res.body).not.toContain('user_santa');
    });

    it('SAFE_LOCK grants an official Alibi for an innocent member (NEVER Santa) when >= 4 suspects remain', async () => {
      const me = makeUser({ locale: 'en' });
      const drawTwoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
      const innocentIds = new Set(['mem_inn1', 'mem_inn2', 'mem_inn3']);

      // Run several times to guard against random selection ever picking Santa
      for (let i = 0; i < 10; i++) {
        vi.clearAllMocks();
        prismaMock.user.findUnique.mockResolvedValue(me);
        prismaMock.groupMember.findUnique.mockResolvedValue({
          id: 'mem_me',
          groupId: 'grp_1',
          userId: me.id,
          group: {
            id: 'grp_1',
            status: 'DRAWN',
            guessCooldownHours: 48,
            members: makeGroupMembers(5), // me + 4 suspects (mem_santa + 3 innocents)
          },
        });
        prismaMock.assignment.findUnique.mockResolvedValue({
          id: 'asgn_in',
          giverMemberId: 'mem_santa',
          receiverMemberId: 'mem_me',
          createdAt: drawTwoDaysAgo,
          giverMember: { user: { displayName: 'Тимур' } },
          miniGameProgresses: [],
        });
        prismaMock.santaGuess.findMany.mockResolvedValue([]);
        prismaMock.detectiveMiniGameProgress.upsert.mockImplementation(
          async ({ create }: { create: Record<string, unknown> }) => ({
            id: `prog_safe_${i}`,
            ...create,
          }),
        );

        const res = await app.inject({
          method: 'POST',
          url: '/api/groups/grp_1/detective/minigames/complete',
          headers: authHeaders(me),
          payload: { gameType: 'SAFE_LOCK' },
        });

        expect(res.statusCode).toBe(200);
        const body = res.json<{
          gameType: string;
          completed: boolean;
          rewardText: string;
          alibiMemberId: string | null;
        }>();

        expect(body.gameType).toBe('SAFE_LOCK');
        expect(body.completed).toBe(true);
        expect(body.alibiMemberId).not.toBeNull();
        expect(body.alibiMemberId).not.toBe('mem_santa');
        expect(body.alibiMemberId).not.toBe('mem_me');
        expect(innocentIds.has(body.alibiMemberId!)).toBe(true);
        expect(body.rewardText).toContain('Official Alibi:');
        expect(res.body).not.toContain('Тимур');
        expect(res.body).not.toContain('mem_santa');
      }
    });

    it('SAFE_LOCK falls back to an anti-letter clue (alibiMemberId: null) when <= 3 suspects remain', async () => {
      const me = makeUser({ locale: 'ru' });
      const drawTwoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          id: 'grp_1',
          status: 'DRAWN',
          guessCooldownHours: 0,
          members: makeGroupMembers(4), // me + 3 suspects (<= 3 remaining)
        },
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_in',
        giverMemberId: 'mem_santa',
        receiverMemberId: 'mem_me',
        createdAt: drawTwoDaysAgo,
        giverMember: { user: { displayName: 'Тимур' } },
        miniGameProgresses: [],
      });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);
      prismaMock.detectiveMiniGameProgress.upsert.mockImplementation(
        async ({ create }: { create: Record<string, unknown> }) => ({
          id: 'prog_safe_small',
          ...create,
        }),
      );

      const res = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/detective/minigames/complete',
        headers: authHeaders(me),
        payload: { gameType: 'SAFE_LOCK' },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        gameType: string;
        completed: boolean;
        rewardText: string;
        alibiMemberId: string | null;
      }>();

      expect(body.gameType).toBe('SAFE_LOCK');
      expect(body.completed).toBe(true);
      expect(body.alibiMemberId).toBeNull();
      const match = body.rewardText.match(/точно НЕТ буквы «([^»]+)»/);
      expect(match).not.toBeNull();
      const absentLetter = match![1];
      expect('ТИМУР').not.toContain(absentLetter);
      expect(res.body).not.toContain('Тимур');
      expect(res.body).not.toContain('mem_santa');
    });
  });

  describe('3. Vibe Quiz anonymity & unlock', () => {
    const santaAnswers = {
      drink: 'A' as const,
      schedule: 'B' as const,
      pet: 'A' as const,
      season: 'B' as const,
      taste: 'A' as const,
    };

    const receiverGuesses = {
      drink: 'A' as const, // match
      schedule: 'A' as const, // miss
      pet: 'A' as const, // match
      season: 'B' as const, // match
      taste: 'B' as const, // miss
    };

    it('keeps revealedSantaVibe null before receiver guesses, even when Santa already submitted their vibe', async () => {
      const me = makeUser();
      const drawOld = new Date(Date.now() - 72 * 60 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_1',
        title: 'Office Santa',
        status: 'DRAWN',
        organizerId: 'user_inn1',
        guessAttemptsLimit: 3,
        guessUnlockDelayHours: 0,
        guessCooldownHours: 0,
        members: makeGroupMembers(5),
        detectiveRounds: [],
      });
      prismaMock.assignment.findUnique
        .mockResolvedValueOnce({
          id: 'asgn_in',
          groupId: 'grp_1',
          giverMemberId: 'mem_santa',
          receiverMemberId: 'mem_me',
          createdAt: drawOld,
          giverMember: { user: { displayName: 'Тимур', avatarUrl: '⛄' } },
          detectiveClues: [],
          miniGameProgresses: [],
          vibeProfile: {
            assignmentId: 'asgn_in',
            santaAnswers,
            receiverGuesses: null,
            matchCount: null,
          },
        })
        .mockResolvedValueOnce({
          id: 'asgn_out',
          groupId: 'grp_1',
          giverMemberId: 'mem_me',
          receiverMemberId: 'mem_inn1',
          createdAt: drawOld,
          detectiveClues: [],
          vibeProfile: null,
        });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);
      prismaMock.detectiveSuspectMark.findMany.mockResolvedValue([]);
      prismaMock.anonymousMessage.count.mockResolvedValue(0);

      const res = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/detective',
        headers: authHeaders(me),
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<{
        vibe: {
          santaVibeReady: boolean;
          receiverGuesses: unknown;
          revealedSantaVibe: unknown;
          matchCount: number | null;
        };
      }>();

      expect(body.vibe.santaVibeReady).toBe(true);
      expect(body.vibe.receiverGuesses).toBeNull();
      expect(body.vibe.revealedSantaVibe).toBeNull();
      expect(body.vibe.matchCount).toBeNull();
    });

    it('unlocks revealedSantaVibe with accurate matchCount after POST /detective/vibe/guess and reflects it on GET /detective', async () => {
      const me = makeUser({ locale: 'ru' });
      const drawOld = new Date(Date.now() - 72 * 60 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          status: 'DRAWN',
          guessCooldownHours: 48,
        },
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_in',
        giverMemberId: 'mem_santa',
        receiverMemberId: 'mem_me',
        createdAt: drawOld,
        vibeProfile: {
          assignmentId: 'asgn_in',
          santaAnswers,
          receiverGuesses: null,
          matchCount: null,
        },
      });
      prismaMock.detectiveVibeProfile.update.mockResolvedValue({
        assignmentId: 'asgn_in',
        santaAnswers,
        receiverGuesses,
        matchCount: 3,
      });
      prismaMock.detectiveMiniGameProgress.upsert.mockResolvedValue({
        assignmentId: 'asgn_in',
        gameType: 'VIBE_QUIZ',
        completed: true,
        scratched: true,
      });

      const guessRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/detective/vibe/guess',
        headers: authHeaders(me),
        payload: { guesses: receiverGuesses },
      });

      expect(guessRes.statusCode).toBe(200);
      const guessBody = guessRes.json<{
        ok: boolean;
        matchCount: number;
        revealedSantaVibe: typeof santaAnswers;
        rewardText: string;
      }>();

      expect(guessBody.ok).toBe(true);
      expect(guessBody.matchCount).toBe(3);
      expect(guessBody.revealedSantaVibe).toEqual(santaAnswers);
      expect(guessBody.rewardText).toContain('3 из 5');
      expect(prismaMock.detectiveVibeProfile.update).toHaveBeenCalledWith({
        where: { assignmentId: 'asgn_in' },
        data: { receiverGuesses, matchCount: 3 },
      });
      expect(prismaMock.detectiveMiniGameProgress.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            assignmentId_gameType: {
              assignmentId: 'asgn_in',
              gameType: 'VIBE_QUIZ',
            },
          },
        }),
      );

      // Subsequent GET /detective now returns revealedSantaVibe and matchCount
      vi.clearAllMocks();
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.assignment.findMany.mockResolvedValue([
        { giftReceived: false },
        { giftReceived: false },
      ]);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_1',
        title: 'Office Santa',
        status: 'DRAWN',
        organizerId: 'user_inn1',
        guessAttemptsLimit: 3,
        guessUnlockDelayHours: 0,
        guessCooldownHours: 48,
        members: makeGroupMembers(5),
        detectiveRounds: [],
      });
      prismaMock.assignment.findUnique
        .mockResolvedValueOnce({
          id: 'asgn_in',
          groupId: 'grp_1',
          giverMemberId: 'mem_santa',
          receiverMemberId: 'mem_me',
          createdAt: drawOld,
          giverMember: { user: { displayName: 'Тимур', avatarUrl: '⛄' } },
          detectiveClues: [],
          miniGameProgresses: [
            {
              gameType: 'VIBE_QUIZ',
              completed: true,
              rewardText: guessBody.rewardText,
              alibiMemberId: null,
              scratched: true,
              completedAt: new Date(),
            },
          ],
          vibeProfile: {
            assignmentId: 'asgn_in',
            santaAnswers,
            receiverGuesses,
            matchCount: 3,
          },
        })
        .mockResolvedValueOnce({
          id: 'asgn_out',
          groupId: 'grp_1',
          giverMemberId: 'mem_me',
          receiverMemberId: 'mem_inn1',
          createdAt: drawOld,
          detectiveClues: [],
          vibeProfile: null,
        });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);
      prismaMock.detectiveSuspectMark.findMany.mockResolvedValue([]);
      prismaMock.anonymousMessage.count.mockResolvedValue(0);

      const boardRes = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/detective',
        headers: authHeaders(me),
      });

      expect(boardRes.statusCode).toBe(200);
      const boardBody = boardRes.json<{
        vibe: {
          santaVibeReady: boolean;
          receiverGuesses: typeof receiverGuesses;
          revealedSantaVibe: typeof santaAnswers;
          matchCount: number;
        };
      }>();

      expect(boardBody.vibe.santaVibeReady).toBe(true);
      expect(boardBody.vibe.receiverGuesses).toEqual(receiverGuesses);
      expect(boardBody.vibe.revealedSantaVibe).toEqual(santaAnswers);
      expect(boardBody.vibe.matchCount).toBe(3);
    });
  });

  describe('4. Personal Suspect Board (PUT /api/groups/:id/detective/board/mark)', () => {
    it('saves SUSPECT, RULED_OUT, and NEUTRAL statuses along with trimmed/nullable personal notes', async () => {
      const me = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          members: makeGroupMembers(5).map((m) => ({ id: m.id })),
        },
      });
      prismaMock.detectiveSuspectMark.upsert.mockImplementation(
        async ({ create }: { create: Record<string, unknown> }) => ({
          id: 'mark_1',
          ...create,
        }),
      );

      // 1) SUSPECT + note
      const suspectRes = await app.inject({
        method: 'PUT',
        url: '/api/groups/grp_1/detective/board/mark',
        headers: authHeaders(me),
        payload: {
          suspectMemberId: 'mem_inn1',
          status: 'SUSPECT',
          note: '  Любит кофе и 5 букв в имени  ',
        },
      });
      expect(suspectRes.statusCode).toBe(200);
      expect(suspectRes.json()).toEqual({
        suspectMemberId: 'mem_inn1',
        status: 'SUSPECT',
        note: 'Любит кофе и 5 букв в имени',
      });

      // 2) RULED_OUT + note
      const ruledOutRes = await app.inject({
        method: 'PUT',
        url: '/api/groups/grp_1/detective/board/mark',
        headers: authHeaders(me),
        payload: {
          suspectMemberId: 'mem_inn2',
          status: 'RULED_OUT',
          note: 'Алиби из сейфа',
        },
      });
      expect(ruledOutRes.statusCode).toBe(200);
      expect(ruledOutRes.json()).toEqual({
        suspectMemberId: 'mem_inn2',
        status: 'RULED_OUT',
        note: 'Алиби из сейфа',
      });

      // 3) NEUTRAL + empty note -> null
      const neutralRes = await app.inject({
        method: 'PUT',
        url: '/api/groups/grp_1/detective/board/mark',
        headers: authHeaders(me),
        payload: {
          suspectMemberId: 'mem_inn1',
          status: 'NEUTRAL',
          note: '   ',
        },
      });
      expect(neutralRes.statusCode).toBe(200);
      expect(neutralRes.json()).toEqual({
        suspectMemberId: 'mem_inn1',
        status: 'NEUTRAL',
        note: null,
      });
    });

    it('rejects marking yourself on the suspect board with 400 VALIDATION_ERROR', async () => {
      const me = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          members: makeGroupMembers(5).map((m) => ({ id: m.id })),
        },
      });

      const res = await app.inject({
        method: 'PUT',
        url: '/api/groups/grp_1/detective/board/mark',
        headers: authHeaders(me),
        payload: {
          suspectMemberId: 'mem_me',
          status: 'SUSPECT',
          note: 'Это я',
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.code).toBe('VALIDATION_ERROR');
      expect(prismaMock.detectiveSuspectMark.upsert).not.toHaveBeenCalled();
    });
  });

  describe('5. Free Secret Santa anonymous chat (no mini-game gating or quota)', () => {
    it('allows reading and sending messages in /chat/santa freely with 0 mini-games won and omits santaQuota', async () => {
      const me = makeUser();
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: { id: 'grp_1', title: 'Office Santa', status: 'DRAWN' },
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_in',
        giverMember: { userId: 'user_santa' },
      });
      prismaMock.anonymousMessage.findMany.mockResolvedValue([]);
      prismaMock.anonymousMessage.updateMany.mockResolvedValue({ count: 0 });
      prismaMock.anonymousMessage.create
        .mockResolvedValueOnce({
          id: 'msg_1',
          assignmentId: 'asgn_in',
          senderRole: 'RECEIVER',
          text: 'Привет, Тайный Санта!',
          createdAt: new Date('2026-12-20T12:00:00.000Z'),
        })
        .mockResolvedValueOnce({
          id: 'msg_2',
          assignmentId: 'asgn_in',
          senderRole: 'RECEIVER',
          text: 'Любишь ли ты чай?',
          createdAt: new Date('2026-12-20T12:01:00.000Z'),
        })
        .mockResolvedValueOnce({
          id: 'msg_3',
          assignmentId: 'asgn_in',
          senderRole: 'RECEIVER',
          text: 'Третье сообщение без лимита!',
          createdAt: new Date('2026-12-20T12:02:00.000Z'),
        });

      const getRes = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/chat/santa',
        headers: authHeaders(me),
      });
      expect(getRes.statusCode).toBe(200);
      const getBody = getRes.json<Record<string, unknown>>();
      expect(getBody.santaQuota).toBeUndefined();
      expect(prismaMock.detectiveMiniGameProgress.count).not.toHaveBeenCalled();

      for (const [idx, text] of [
        'Привет, Тайный Санта!',
        'Любишь ли ты чай?',
        'Третье сообщение без лимита!',
      ].entries()) {
        const postRes = await app.inject({
          method: 'POST',
          url: '/api/groups/grp_1/chat/santa',
          headers: authHeaders(me),
          payload: { text },
        });
        expect(postRes.statusCode).toBe(201);
        expect(
          postRes.json<{ message: { id: string; isMine: boolean; text: string } }>().message,
        ).toMatchObject({
          id: `msg_${idx + 1}`,
          isMine: true,
          text,
        });
      }
      expect(prismaMock.anonymousMessage.create).toHaveBeenCalledTimes(3);
    });
  });

  describe('6. Gift-received lock on detective guess and manual reveal', () => {
    it('GET /detective reports GIFTS_NOT_ALL_RECEIVED lock (precedence over INITIAL_LOCK) and omits santaChatQuota', async () => {
      const me = makeUser();
      const recentDraw = new Date(Date.now() - 10 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_1',
        title: 'Office Santa',
        status: 'DRAWN',
        organizerId: 'user_inn1',
        guessAttemptsLimit: 3,
        guessUnlockDelayHours: 48,
        guessCooldownHours: 48,
        members: makeGroupMembers(5),
        detectiveRounds: [],
      });
      prismaMock.assignment.findUnique
        .mockResolvedValueOnce({
          id: 'asgn_in',
          groupId: 'grp_1',
          giverMemberId: 'mem_santa',
          receiverMemberId: 'mem_me',
          createdAt: recentDraw,
          giverMember: { user: { displayName: 'Тимур', avatarUrl: '⛄' } },
          detectiveClues: [],
          miniGameProgresses: [],
          vibeProfile: null,
        })
        .mockResolvedValueOnce({
          id: 'asgn_out',
          groupId: 'grp_1',
          giverMemberId: 'mem_me',
          receiverMemberId: 'mem_inn1',
          createdAt: recentDraw,
          detectiveClues: [],
          vibeProfile: null,
        });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);
      prismaMock.detectiveSuspectMark.findMany.mockResolvedValue([]);
      prismaMock.assignment.findMany.mockResolvedValue([
        { giftReceived: true },
        { giftReceived: true },
        { giftReceived: false },
      ]);

      const res = await app.inject({
        method: 'GET',
        url: '/api/groups/grp_1/detective',
        headers: authHeaders(me),
      });

      expect(res.statusCode).toBe(200);
      const body = res.json<Record<string, unknown>>();
      expect(body.santaChatQuota).toBeUndefined();
      expect(body.allGiftsReceived).toBe(false);
      expect(body.giftsReceivedCount).toBe(2);
      expect(body.giftsTotalCount).toBe(3);
      expect(body.canGuessNow).toBe(false);
      expect(body.guessLockReason).toBe('GIFTS_NOT_ALL_RECEIVED');
      expect(body.nextGuessAt).toBeNull();
    });

    it('POST /detective/guess returns 400 GIFTS_NOT_ALL_RECEIVED until all assignments have giftReceived === true, then succeeds', async () => {
      const me = makeUser();
      const drawOld = new Date(Date.now() - 72 * 60 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue(me);
      prismaMock.groupMember.findUnique.mockResolvedValue({
        id: 'mem_me',
        groupId: 'grp_1',
        userId: me.id,
        group: {
          id: 'grp_1',
          status: 'DRAWN',
          guessAttemptsLimit: 3,
          guessUnlockDelayHours: 0,
          guessCooldownHours: 0,
          members: makeGroupMembers(5).map((m) => ({ id: m.id })),
        },
      });
      prismaMock.assignment.findUnique.mockResolvedValue({
        id: 'asgn_in',
        groupId: 'grp_1',
        giverMemberId: 'mem_santa',
        receiverMemberId: 'mem_me',
        createdAt: drawOld,
        giverMember: { user: { displayName: 'Тимур', avatarUrl: '⛄' } },
      });
      prismaMock.santaGuess.findMany.mockResolvedValue([]);

      // Blocked when at least one gift is not received
      prismaMock.assignment.findMany.mockResolvedValueOnce([
        { giftReceived: true },
        { giftReceived: false },
      ]);

      const blockedRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/detective/guess',
        headers: authHeaders(me),
        payload: { guessedMemberId: 'mem_santa' },
      });
      expect(blockedRes.statusCode).toBe(400);
      expect(blockedRes.json<ErrorBody>().error.code).toBe('GIFTS_NOT_ALL_RECEIVED');
      expect(prismaMock.santaGuess.create).not.toHaveBeenCalled();

      // Succeeds once all assignments have giftReceived === true
      prismaMock.assignment.findMany.mockResolvedValueOnce([
        { giftReceived: true },
        { giftReceived: true },
      ]);
      prismaMock.santaGuess.create.mockResolvedValue({
        id: 'guess_1',
        groupId: 'grp_1',
        guesserMemberId: 'mem_me',
        guessedMemberId: 'mem_santa',
        isCorrect: true,
      });

      const okRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/detective/guess',
        headers: authHeaders(me),
        payload: { guessedMemberId: 'mem_santa' },
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json()).toMatchObject({
        isCorrect: true,
        attemptsUsed: 1,
        attemptsRemaining: 0,
        solvedSanta: { displayName: 'Тимур', avatarUrl: '⛄' },
      });
    });

    it('POST /reveal returns 400 GIFTS_NOT_ALL_RECEIVED while any assignment has giftReceived === false, then succeeds once all received', async () => {
      const organizer = makeUser({ id: 'user_org', displayName: 'Организатор' });
      prismaMock.user.findUnique.mockResolvedValue(organizer);
      prismaMock.group.findUnique.mockResolvedValue({
        id: 'grp_1',
        title: 'Office Santa',
        status: 'DRAWN',
        organizerId: organizer.id,
        members: [{ userId: 'user_org' }, { userId: 'user_me' }],
      });

      // Blocked when any assignment has giftReceived === false
      prismaMock.assignment.findMany.mockResolvedValueOnce([
        { giftReceived: true },
        { giftReceived: false },
      ]);

      const blockedRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/reveal',
        headers: authHeaders(organizer),
      });
      expect(blockedRes.statusCode).toBe(400);
      expect(blockedRes.json<ErrorBody>().error.code).toBe('GIFTS_NOT_ALL_RECEIVED');
      expect(prismaMock.group.updateMany).not.toHaveBeenCalled();

      // Succeeds once all assignments have giftReceived === true
      prismaMock.assignment.findMany.mockResolvedValueOnce([
        { giftReceived: true },
        { giftReceived: true },
      ]);
      prismaMock.group.updateMany.mockResolvedValue({ count: 1 });

      const okRes = await app.inject({
        method: 'POST',
        url: '/api/groups/grp_1/reveal',
        headers: authHeaders(organizer),
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json()).toEqual({ status: 'REVEALED' });
      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_1', status: 'DRAWN' },
        data: { status: 'REVEALED' },
      });
    });
  });
});
