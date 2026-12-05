import type { FastifyInstance } from 'fastify';
import {
  CreateDetectiveRoundSchema,
  SubmitDetectiveClueSchema,
  SubmitSantaGuessSchema,
  UpdateDetectiveSettingsSchema,
} from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { type BackendLocale, normalizeLocale, tBackend } from '../../lib/i18n.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { notifyUser } from '../notifications/notifications.service.js';

function computeAutoClueText(
  clueType: string,
  giverDisplayName: string,
  giverJoinRank: number,
  totalMembers: number,
  locale: BackendLocale,
): string | null {
  const cleanName = giverDisplayName.trim();
  const firstChar = Array.from(cleanName)[0]?.toUpperCase() ?? '?';
  const charCount = Array.from(cleanName.replace(/\s+/g, '')).length;

  if (clueType === 'AUTO_INITIAL') {
    if (locale === 'kk') return `Құпия Аяз Атаңның есімі «${firstChar}» әрпінен басталады`;
    if (locale === 'en') return `Your Secret Santa's name starts with "${firstChar}"`;
    return `Имя твоего Тайного Санты начинается на букву «${firstChar}»`;
  }

  if (clueType === 'AUTO_NAME_LENGTH') {
    if (locale === 'kk') return `Құпия Аяз Атаңның есімінде ${charCount} әріп бар`;
    if (locale === 'en') return `Your Secret Santa's name has ${charCount} letters`;
    return `В имени твоего Тайного Санты ровно ${charCount} букв`;
  }

  if (clueType === 'AUTO_JOIN_ORDER') {
    const half = Math.ceil(totalMembers / 2);
    const early = giverJoinRank <= half;
    if (locale === 'kk') {
      return early
        ? 'Сенің Сантаң топқа алғашқылардың бірі болып қосылды'
        : 'Сенің Сантаң топқа екінші жартысында қосылды';
    }
    if (locale === 'en') {
      return early
        ? 'Your Secret Santa joined among the first half of the group'
        : 'Your Secret Santa joined in the second half of the group';
    }
    return early
      ? 'Твой Тайный Санта вступил в группу в числе первых'
      : 'Твой Тайный Санта присоединился к группе во второй половине';
  }

  return null;
}

const HOUR_MS = 60 * 60 * 1000;

function computeGuessWindow(params: {
  status: string;
  hasSolved: boolean;
  attemptsRemaining: number;
  drawCreatedAt: Date | null;
  lastGuessAt: Date | null;
  unlockDelayHours: number;
  cooldownHours: number;
}): {
  canGuessNow: boolean;
  guessLockReason: 'INITIAL_LOCK' | 'COOLDOWN' | null;
  nextGuessAt: string | null;
} {
  if (params.status !== 'DRAWN' || params.hasSolved || params.attemptsRemaining <= 0) {
    return { canGuessNow: false, guessLockReason: null, nextGuessAt: null };
  }

  const nowMs = Date.now();
  if (params.drawCreatedAt && params.unlockDelayHours > 0) {
    const firstUnlockMs = params.drawCreatedAt.getTime() + params.unlockDelayHours * HOUR_MS;
    if (nowMs < firstUnlockMs) {
      return {
        canGuessNow: false,
        guessLockReason: 'INITIAL_LOCK',
        nextGuessAt: new Date(firstUnlockMs).toISOString(),
      };
    }
  }

  if (params.lastGuessAt && params.cooldownHours > 0) {
    const nextReadyMs = params.lastGuessAt.getTime() + params.cooldownHours * HOUR_MS;
    if (nowMs < nextReadyMs) {
      return {
        canGuessNow: false,
        guessLockReason: 'COOLDOWN',
        nextGuessAt: new Date(nextReadyMs).toISOString(),
      };
    }
  }

  return { canGuessNow: true, guessLockReason: null, nextGuessAt: null };
}

export async function registerDetectiveRoutes(app: FastifyInstance): Promise<void> {
  // Get detective board state for current member (strict anonymity!)
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/detective',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const userLocale = normalizeLocale(request.currentUser!.locale);
      const groupId = request.params.id;

      const group = await prisma.group.findUnique({
        where: { id: groupId },
        include: {
          members: {
            orderBy: { joinedAt: 'asc' },
            include: {
              user: { select: { id: true, displayName: true, avatarUrl: true } },
            },
          },
          detectiveRounds: {
            orderBy: { orderIndex: 'asc' },
          },
        },
      });

      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      }

      const myMember = group.members.find((m) => m.userId === userId);
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const isOrganizer = group.organizerId === userId;
      const suspects = group.members
        .filter((m) => m.id !== myMember.id)
        .map((m) => ({
          id: m.id,
          displayName: m.user.displayName,
          avatarUrl: m.user.avatarUrl,
        }));

      if (group.status === 'OPEN') {
        return {
          status: group.status,
          isOrganizer,
          guessAttemptsLimit: group.guessAttemptsLimit,
          guessUnlockDelayHours: group.guessUnlockDelayHours,
          guessCooldownHours: group.guessCooldownHours,
          attemptsUsed: 0,
          attemptsRemaining: group.guessAttemptsLimit,
          canGuessNow: false,
          guessLockReason: null,
          nextGuessAt: null,
          hasSolved: false,
          solvedSanta: null,
          rounds: group.detectiveRounds.map((r) => ({
            id: r.id,
            orderIndex: r.orderIndex,
            title: r.title,
            prompt: r.prompt,
            clueType: r.clueType,
            createdAt: r.createdAt.toISOString(),
            receivedClue: null,
            mySubmittedClue: null,
          })),
          myGuesses: [],
          suspects,
          ...(isOrganizer
            ? {
                organizerStats: {
                  totalMembers: group.members.length,
                  solvedCount: 0,
                  totalGuesses: 0,
                  roundsCount: group.detectiveRounds.length,
                },
              }
            : {}),
        };
      }

      const [receivedAssignment, givenAssignment, myGuesses] = await Promise.all([
        prisma.assignment.findUnique({
          where: { receiverMemberId: myMember.id },
          include: {
            giverMember: {
              include: {
                user: { select: { displayName: true, avatarUrl: true } },
              },
            },
            detectiveClues: true,
          },
        }),
        prisma.assignment.findUnique({
          where: { giverMemberId: myMember.id },
          include: {
            detectiveClues: true,
          },
        }),
        prisma.santaGuess.findMany({
          where: { groupId, guesserMemberId: myMember.id },
          orderBy: { createdAt: 'asc' },
          include: {
            guessedMember: {
              include: { user: { select: { displayName: true, avatarUrl: true } } },
            },
          },
        }),
      ]);

      const receivedClueByRound = new Map(
        (receivedAssignment?.detectiveClues ?? []).map((c) => [c.roundId, c]),
      );
      const mySubmittedClueByRound = new Map(
        (givenAssignment?.detectiveClues ?? []).map((c) => [c.roundId, c]),
      );

      const giverJoinIndex = receivedAssignment
        ? group.members.findIndex((m) => m.id === receivedAssignment.giverMemberId) + 1
        : 1;

      const hasSolved = myGuesses.some((g) => g.isCorrect);
      const attemptsUsed = myGuesses.length;
      const attemptsRemaining = hasSolved
        ? 0
        : Math.max(0, group.guessAttemptsLimit - attemptsUsed);

      const lastGuessAt = myGuesses.length > 0 ? myGuesses[myGuesses.length - 1].createdAt : null;
      const guessWindow = computeGuessWindow({
        status: group.status,
        hasSolved,
        attemptsRemaining,
        drawCreatedAt: receivedAssignment?.createdAt ?? null,
        lastGuessAt,
        unlockDelayHours: group.guessUnlockDelayHours,
        cooldownHours: group.guessCooldownHours,
      });

      const solvedSanta =
        (hasSolved || group.status === 'REVEALED') && receivedAssignment
          ? {
              displayName: receivedAssignment.giverMember.user.displayName,
              avatarUrl: receivedAssignment.giverMember.user.avatarUrl,
            }
          : null;

      let organizerStats:
        | {
            totalMembers: number;
            solvedCount: number;
            totalGuesses: number;
            roundsCount: number;
          }
        | undefined;

      if (isOrganizer) {
        const allGuesses = await prisma.santaGuess.findMany({
          where: { groupId },
          select: { guesserMemberId: true, isCorrect: true },
        });
        const solvedMembers = new Set(
          allGuesses.filter((g) => g.isCorrect).map((g) => g.guesserMemberId),
        );
        organizerStats = {
          totalMembers: group.members.length,
          solvedCount: solvedMembers.size,
          totalGuesses: allGuesses.length,
          roundsCount: group.detectiveRounds.length,
        };
      }

      const rounds = group.detectiveRounds.map((round) => {
        const manualReceived = receivedClueByRound.get(round.id);
        let receivedClue: { content: string; isAuto: boolean; createdAt: string } | null = null;

        if (round.clueType === 'SANTA_NOTE') {
          if (manualReceived) {
            receivedClue = {
              content: manualReceived.content,
              isAuto: false,
              createdAt: manualReceived.updatedAt.toISOString(),
            };
          }
        } else if (receivedAssignment) {
          const autoText = computeAutoClueText(
            round.clueType,
            receivedAssignment.giverMember.user.displayName,
            giverJoinIndex,
            group.members.length,
            userLocale,
          );
          if (autoText) {
            receivedClue = {
              content: autoText,
              isAuto: true,
              createdAt: round.createdAt.toISOString(),
            };
          }
        }

        const myClue = mySubmittedClueByRound.get(round.id);

        return {
          id: round.id,
          orderIndex: round.orderIndex,
          title: round.title,
          prompt: round.prompt,
          clueType: round.clueType,
          createdAt: round.createdAt.toISOString(),
          receivedClue,
          mySubmittedClue: myClue
            ? {
                content: myClue.content,
                updatedAt: myClue.updatedAt.toISOString(),
              }
            : null,
        };
      });

      return {
        status: group.status,
        isOrganizer,
        guessAttemptsLimit: group.guessAttemptsLimit,
        guessUnlockDelayHours: group.guessUnlockDelayHours,
        guessCooldownHours: group.guessCooldownHours,
        attemptsUsed,
        attemptsRemaining,
        canGuessNow: guessWindow.canGuessNow,
        guessLockReason: guessWindow.guessLockReason,
        nextGuessAt: guessWindow.nextGuessAt,
        hasSolved,
        solvedSanta,
        rounds,
        myGuesses: myGuesses.map((g) => ({
          id: g.id,
          guessedMemberId: g.guessedMemberId,
          guessedName: g.guessedMember.user.displayName,
          guessedAvatarUrl: g.guessedMember.user.avatarUrl,
          isCorrect: g.isCorrect,
          createdAt: g.createdAt.toISOString(),
        })),
        suspects,
        ...(organizerStats ? { organizerStats } : {}),
      };
    },
  );

  // Organizer publishes a new detective clue round (sets game pace)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/detective/rounds',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const body = CreateDetectiveRoundSchema.parse(request.body);

      const group = await prisma.group.findUnique({
        where: { id: groupId },
        include: {
          members: { select: { userId: true } },
          detectiveRounds: { select: { orderIndex: true } },
        },
      });

      if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      if (group.organizerId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the organizer can manage detective rounds');
      }
      if (group.detectiveRounds.length >= 6) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Maximum 6 clue waves allowed per investigation board',
        );
      }

      const maxOrder = group.detectiveRounds.reduce((acc, r) => Math.max(acc, r.orderIndex), 0);
      const created = await prisma.detectiveRound.create({
        data: {
          groupId,
          orderIndex: maxOrder + 1,
          title: body.title,
          prompt: body.prompt,
          clueType: body.clueType,
          isPublished: true,
        },
      });

      if (group.status === 'DRAWN') {
        void Promise.allSettled(
          group.members.map((m) =>
            notifyUser(m.userId, (locale) => ({
              type: 'DETECTIVE_ROUND_ADDED',
              title: tBackend(locale, 'notif.detectiveRoundAdded.title', {
                groupTitle: group.title,
              }),
              body: tBackend(locale, 'notif.detectiveRoundAdded.body', {
                roundTitle: created.title,
              }),
              linkUrl: `/groups/${groupId}?tab=reveal`,
            })),
          ),
        );
      }

      return reply.status(201).send({
        round: {
          id: created.id,
          orderIndex: created.orderIndex,
          title: created.title,
          prompt: created.prompt,
          clueType: created.clueType,
          createdAt: created.createdAt.toISOString(),
        },
      });
    },
  );

  // Organizer removes a detective clue round
  app.delete<{ Params: { id: string; roundId: string } }>(
    '/api/groups/:id/detective/rounds/:roundId',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const { id: groupId, roundId } = request.params;

      const group = await prisma.group.findUnique({ where: { id: groupId } });
      if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      if (group.organizerId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the organizer can manage detective rounds');
      }

      await prisma.detectiveRound.deleteMany({
        where: { id: roundId, groupId },
      });

      return reply.status(204).send();
    },
  );

  // Organizer adjusts guess attempts limit & cooldown pacing
  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id/detective/settings',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const body = UpdateDetectiveSettingsSchema.parse(request.body);

      const group = await prisma.group.findUnique({ where: { id: groupId } });
      if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      if (group.organizerId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the organizer can update detective settings');
      }

      const updated = await prisma.group.update({
        where: { id: groupId },
        data: {
          ...(body.guessAttemptsLimit !== undefined
            ? { guessAttemptsLimit: body.guessAttemptsLimit }
            : {}),
          ...(body.guessUnlockDelayHours !== undefined
            ? { guessUnlockDelayHours: body.guessUnlockDelayHours }
            : {}),
          ...(body.guessCooldownHours !== undefined
            ? { guessCooldownHours: body.guessCooldownHours }
            : {}),
        },
      });

      return {
        guessAttemptsLimit: updated.guessAttemptsLimit,
        guessUnlockDelayHours: updated.guessUnlockDelayHours,
        guessCooldownHours: updated.guessCooldownHours,
      };
    },
  );

  // Member (as Secret Santa) submits a clue for their assigned receiver for a SANTA_NOTE round
  app.post<{ Params: { id: string; roundId: string } }>(
    '/api/groups/:id/detective/rounds/:roundId/clue',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const { id: groupId, roundId } = request.params;
      const { content } = SubmitDetectiveClueSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: true },
      });
      if (!myMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');
      if (myMember.group.status === 'OPEN') {
        throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');
      }

      const round = await prisma.detectiveRound.findFirst({
        where: { id: roundId, groupId },
      });
      if (!round) throw new AppError(404, 'VALIDATION_ERROR', 'Clue round not found');
      if (round.clueType !== 'SANTA_NOTE') {
        throw new AppError(400, 'VALIDATION_ERROR', 'This round uses automatic clues');
      }

      const givenAssignment = await prisma.assignment.findUnique({
        where: { giverMemberId: myMember.id },
        include: { receiverMember: { select: { userId: true } } },
      });
      if (!givenAssignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
      }

      const clue = await prisma.detectiveClue.upsert({
        where: {
          roundId_assignmentId: {
            roundId: round.id,
            assignmentId: givenAssignment.id,
          },
        },
        update: { content },
        create: {
          roundId: round.id,
          assignmentId: givenAssignment.id,
          content,
        },
      });

      void notifyUser(givenAssignment.receiverMember.userId, (locale) => ({
        type: 'DETECTIVE_CLUE_SUBMITTED',
        title: tBackend(locale, 'notif.detectiveClueSubmitted.title'),
        body: tBackend(locale, 'notif.detectiveClueSubmitted.body', {
          groupTitle: myMember.group.title,
        }),
        linkUrl: `/groups/${groupId}?tab=reveal`,
      })).catch(() => {});

      return {
        clue: {
          id: clue.id,
          content: clue.content,
          updatedAt: clue.updatedAt.toISOString(),
        },
      };
    },
  );

  // Member guesses who their Secret Santa is!
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/detective/guess',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const { guessedMemberId } = SubmitSantaGuessSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: {
          group: {
            include: {
              members: { select: { id: true } },
            },
          },
        },
      });

      if (!myMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');
      if (myMember.group.status === 'OPEN') {
        throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');
      }
      if (myMember.group.status === 'REVEALED') {
        throw new AppError(400, 'GROUP_CLOSED', 'Secret Santas have already been revealed');
      }
      if (guessedMemberId === myMember.id) {
        throw new AppError(400, 'VALIDATION_ERROR', 'You cannot guess yourself');
      }
      if (!myMember.group.members.some((m) => m.id === guessedMemberId)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid suspect member');
      }

      const result = await prisma.$transaction(async (tx) => {
        // Serialize concurrent guess attempts for this member to prevent race-condition brute-force
        await tx.$executeRaw`SELECT id FROM "GroupMember" WHERE id = ${myMember.id} FOR UPDATE`;

        const [receivedAssignment, existingGuesses] = await Promise.all([
          tx.assignment.findUnique({
            where: { receiverMemberId: myMember.id },
            include: {
              giverMember: {
                include: {
                  user: { select: { displayName: true, avatarUrl: true } },
                },
              },
            },
          }),
          tx.santaGuess.findMany({
            where: { groupId, guesserMemberId: myMember.id },
            orderBy: { createdAt: 'asc' },
          }),
        ]);

        if (!receivedAssignment) {
          throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
        }

        if (existingGuesses.some((g) => g.isCorrect)) {
          throw new AppError(400, 'VALIDATION_ERROR', 'You have already solved your Secret Santa');
        }

        if (existingGuesses.some((g) => g.guessedMemberId === guessedMemberId)) {
          throw new AppError(400, 'VALIDATION_ERROR', 'You already tried this suspect');
        }

        if (existingGuesses.length >= myMember.group.guessAttemptsLimit) {
          throw new AppError(400, 'VALIDATION_ERROR', 'No guess attempts remaining');
        }

        const lastGuessAt =
          existingGuesses.length > 0 ? existingGuesses[existingGuesses.length - 1].createdAt : null;
        const guessWindow = computeGuessWindow({
          status: myMember.group.status,
          hasSolved: false,
          attemptsRemaining: myMember.group.guessAttemptsLimit - existingGuesses.length,
          drawCreatedAt: receivedAssignment.createdAt,
          lastGuessAt,
          unlockDelayHours: myMember.group.guessUnlockDelayHours,
          cooldownHours: myMember.group.guessCooldownHours,
        });

        if (!guessWindow.canGuessNow) {
          throw new AppError(
            400,
            'GUESS_LOCKED',
            guessWindow.guessLockReason === 'INITIAL_LOCK'
              ? 'Первые пару дней после жеребьёвки угадывать нельзя — собирай улики!'
              : 'Попытка на перезарядке — подожди пару дней до следующей попытки!',
            { nextGuessAt: guessWindow.nextGuessAt, reason: guessWindow.guessLockReason },
          );
        }

        const isCorrect = receivedAssignment.giverMemberId === guessedMemberId;
        await tx.santaGuess.create({
          data: {
            groupId,
            guesserMemberId: myMember.id,
            guessedMemberId,
            isCorrect,
          },
        });

        const attemptsUsed = existingGuesses.length + 1;
        const attemptsRemaining = isCorrect
          ? 0
          : Math.max(0, myMember.group.guessAttemptsLimit - attemptsUsed);

        return {
          isCorrect,
          attemptsUsed,
          attemptsRemaining,
          solvedSanta: isCorrect
            ? {
                displayName: receivedAssignment.giverMember.user.displayName,
                avatarUrl: receivedAssignment.giverMember.user.avatarUrl,
              }
            : null,
        };
      });

      return result;
    },
  );
}
