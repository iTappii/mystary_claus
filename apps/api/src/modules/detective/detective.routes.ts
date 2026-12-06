import type { FastifyInstance } from 'fastify';
import {
  CompleteDetectiveMiniGameSchema,
  CreateDetectiveRoundSchema,
  ScratchMiniGameRewardSchema,
  SubmitDetectiveClueSchema,
  SubmitSantaGuessSchema,
  SubmitSantaVibeSchema,
  SubmitVibeGuessSchema,
  UpdateDetectiveSettingsSchema,
  UpdateSuspectMarkSchema,
  VIBE_QUESTION_KEYS,
  type DetectiveMiniGameType,
  type VibeChoice,
  type VibeQuestionKey,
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

const VOWEL_SET = new Set(
  Array.from('аеёиоуыэюяәөүұіaeiouyАЕЁИОУЫЭЮЯӘӨҮҰІAEIOUY'),
);
const COMMON_CYRILLIC_LETTERS = [
  'А', 'Е', 'И', 'О', 'Н', 'Р', 'С', 'Т', 'К', 'Л', 'М', 'Д', 'В',
  'П', 'У', 'Я', 'Г', 'Б', 'З', 'Ч', 'Ж', 'Ш', 'Ю', 'Ф', 'Щ', 'Э',
];
const COMMON_LATIN_LETTERS = [
  'A', 'E', 'I', 'O', 'N', 'R', 'S', 'T', 'L', 'M', 'D', 'C',
  'P', 'U', 'G', 'B', 'H', 'K', 'V', 'W', 'Y', 'F', 'J', 'Q', 'X', 'Z',
];

function computeMemorySoftClue(giverDisplayName: string, locale: BackendLocale): string {
  const letters = Array.from(giverDisplayName.replace(/[^a-zA-Zа-яА-ЯёЁәіңғүұқөһӘІҢҒҮҰҚӨҺ]/g, ''));
  const total = letters.length;
  const isEven = total % 2 === 0;
  let vowels = 0;
  for (const ch of letters) {
    if (VOWEL_SET.has(ch)) vowels += 1;
  }
  const consonants = total - vowels;

  if (locale === 'en') {
    const parity = isEven ? 'an even' : 'an odd';
    const ratio =
      consonants > vowels
        ? 'more consonants than vowels'
        : vowels > consonants
          ? 'more vowels than consonants'
          : 'an equal number of vowels and consonants';
    return `Your Secret Santa's name has ${parity} number of letters and ${ratio}.`;
  }

  if (locale === 'kk') {
    const parity = isEven ? 'жұп' : 'тақ';
    const ratio =
      consonants > vowels
        ? 'дауыссыз дыбыстар дауыстылардан көп'
        : vowels > consonants
          ? 'дауысты дыбыстар дауыссыздардан көп'
          : 'дауысты мен дауыссыз дыбыстар саны тең';
    return `Құпия Аяз Атаңның есімінде әріптер саны ${parity}, ал ${ratio}.`;
  }

  const parity = isEven ? 'чётное' : 'нечётное';
  const ratio =
    consonants > vowels
      ? 'согласных больше, чем гласных'
      : vowels > consonants
        ? 'гласных больше, чем согласных'
        : 'гласных и согласных поровну';
  return `В имени твоего Тайного Санты ${parity} число букв, а ${ratio}.`;
}

function computeSafeLockSoftReward(params: {
  giverMemberId: string;
  giverDisplayName: string;
  allSuspects: Array<{ id: string; displayName: string }>;
  alreadyEliminatedIds: Set<string>;
  locale: BackendLocale;
}): { rewardText: string; alibiMemberId: string | null } {
  const remainingAll = params.allSuspects.filter((s) => !params.alreadyEliminatedIds.has(s.id));
  const innocentPool = remainingAll.filter((s) => s.id !== params.giverMemberId);

  const letters = Array.from(
    params.giverDisplayName.replace(/[^a-zA-Zа-яА-ЯёЁәіңғүұқөһӘІҢҒҮҰҚӨҺ]/g, ''),
  );
  const nameLen = letters.length || Array.from(params.giverDisplayName.trim()).length;
  const lastChar = (letters[letters.length - 1] ?? Array.from(params.giverDisplayName.trim()).pop() ?? '?').toUpperCase();

  if (remainingAll.length >= 4 && innocentPool.length >= 1) {
    const picked = innocentPool[Math.floor(Math.random() * innocentPool.length)];
    let rewardText: string;
    if (params.locale === 'en') {
      rewardText = `Official Alibi: ${picked.displayName} is definitely NOT your Secret Santa! Also from the safe: your Santa's name has ${nameLen} letters and ends with "${lastChar}".`;
    } else if (params.locale === 'kk') {
      rewardText = `Ресми алиби: ${picked.displayName} — сенің Құпия Аяз Атаң ЕМЕС! Ал сейфтен: шын Сантаның есімі ${nameLen} әріптен тұрады және «${lastChar}» әрпімен аяқталады.`;
    } else {
      rewardText = `Официальное алиби: ${picked.displayName} — точно НЕ твой Тайный Санта! А из сейфа: имя настоящего Санты состоит из ${nameLen} букв и заканчивается на «${lastChar}».`;
    }
    return { rewardText, alibiMemberId: picked.id };
  }

  let rewardText: string;
  if (params.locale === 'en') {
    rewardText = `Final clue from the safe: your Secret Santa's name has ${nameLen} letters and ends with "${lastChar}"!`;
  } else if (params.locale === 'kk') {
    rewardText = `Сейфтен финалдық айғақ: Құпия Аяз Атаңның есімі ${nameLen} әріптен тұрады және «${lastChar}» әрпімен аяқталады!`;
  } else {
    rewardText = `Финальная зацепка из сейфа: имя твоего Тайного Санты состоит из ${nameLen} букв и заканчивается на «${lastChar}»!`;
  }
  return { rewardText, alibiMemberId: null };
}

function parseVibeAnswers(raw: unknown): Record<VibeQuestionKey, VibeChoice> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const out = {} as Record<VibeQuestionKey, VibeChoice>;
  for (const key of VIBE_QUESTION_KEYS) {
    const val = record[key];
    if (val !== 'A' && val !== 'B') return null;
    out[key] = val;
  }
  return out;
}

const HOUR_MS = 60 * 60 * 1000;

function computeGuessWindow(params: {
  status: string;
  hasSolved: boolean;
  attemptsRemaining: number;
  allGiftsReceived: boolean;
  drawCreatedAt: Date | null;
  lastGuessAt: Date | null;
  unlockDelayHours: number;
  cooldownHours: number;
}): {
  canGuessNow: boolean;
  guessLockReason: 'GIFTS_NOT_ALL_RECEIVED' | 'INITIAL_LOCK' | 'COOLDOWN' | null;
  nextGuessAt: string | null;
} {
  if (params.status !== 'DRAWN' || params.hasSolved || params.attemptsRemaining <= 0) {
    return { canGuessNow: false, guessLockReason: null, nextGuessAt: null };
  }

  if (!params.allGiftsReceived) {
    return {
      canGuessNow: false,
      guessLockReason: 'GIFTS_NOT_ALL_RECEIVED',
      nextGuessAt: null,
    };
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

function computeMiniGameUnlock(
  gameType: DetectiveMiniGameType,
  drawCreatedAt: Date | null,
  cooldownHours: number,
  groupStatus: string,
): { isUnlocked: boolean; unlockAt: string | null } {
  if (groupStatus === 'OPEN' || !drawCreatedAt) {
    return { isUnlocked: false, unlockAt: null };
  }
  if (groupStatus === 'REVEALED' || gameType === 'MEMORY' || cooldownHours <= 0) {
    return { isUnlocked: true, unlockAt: null };
  }

  // Stagger unlocks gradually based on group pacing (default 48h -> Vibe Quiz +24h, Safe Lock finale +48h)
  const delayHours =
    gameType === 'VIBE_QUIZ' ? Math.max(12, Math.round(cooldownHours / 2)) : cooldownHours;
  const unlockMs = drawCreatedAt.getTime() + delayHours * HOUR_MS;
  if (Date.now() >= unlockMs) {
    return { isUnlocked: true, unlockAt: null };
  }
  return { isUnlocked: false, unlockAt: new Date(unlockMs).toISOString() };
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
          allGiftsReceived: false,
          giftsReceivedCount: 0,
          giftsTotalCount: 0,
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
          miniGames: (['MEMORY', 'SAFE_LOCK', 'VIBE_QUIZ'] as DetectiveMiniGameType[]).map(
            (gameType) => ({
              gameType,
              completed: false,
              isUnlocked: false,
              unlockAt: null,
              rewardText: null,
              alibiMemberId: null,
              scratched: false,
              completedAt: null,
            }),
          ),
          vibe: {
            mySantaSubmitted: false,
            mySantaAnswers: null,
            santaVibeReady: false,
            receiverGuesses: null,
            revealedSantaVibe: null,
            matchCount: null,
          },
          suspectMarks: [],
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

      const [receivedAssignment, givenAssignment, myGuesses, suspectMarks, groupAssignments] =
        await Promise.all([
          prisma.assignment.findUnique({
            where: { receiverMemberId: myMember.id },
            include: {
              giverMember: {
                include: {
                  user: { select: { displayName: true, avatarUrl: true } },
                },
              },
              detectiveClues: true,
              miniGameProgresses: true,
              vibeProfile: true,
            },
          }),
          prisma.assignment.findUnique({
            where: { giverMemberId: myMember.id },
            include: {
              detectiveClues: true,
              vibeProfile: true,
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
          prisma.detectiveSuspectMark.findMany({
            where: { groupId, ownerMemberId: myMember.id },
          }),
          prisma.assignment.findMany({
            where: { groupId },
            select: { giftReceived: true },
          }),
        ]);

      const giftsTotalCount = groupAssignments.length;
      const giftsReceivedCount = groupAssignments.filter((a) => a.giftReceived).length;
      const allGiftsReceived = giftsTotalCount > 0 && giftsReceivedCount >= giftsTotalCount;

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
        allGiftsReceived,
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

      let effectiveRounds = group.detectiveRounds;
      if (
        group.status === 'DRAWN' &&
        effectiveRounds.length === 0 &&
        typeof prisma.detectiveRound?.create === 'function'
      ) {
        try {
          const emojiTitle =
            userLocale === 'kk'
              ? 'Өзің туралы 3 эмодзи'
              : userLocale === 'en'
                ? '3 Emojis About Me'
                : '3 эмодзи о себе';
          const emojiPrompt =
            userLocale === 'kk'
              ? 'Өзіңді дәл 3 эмодзимен сипатта (мысалы: 🎸 ☕ 🏔️) — алушың оны айғақтар тақтасынан көреді!'
              : userLocale === 'en'
                ? 'Describe yourself in 3 emojis (e.g. 🎸 ☕ 🏔️) — your recipient will see them on the clue board!'
                : 'Опиши себя ровно тремя эмодзи (например: 🎸 ☕ 🏔️) — твой получатель увидит их на доске улик!';
          const seeded = await prisma.detectiveRound.create({
            data: {
              groupId,
              orderIndex: 1,
              title: emojiTitle,
              prompt: emojiPrompt,
              clueType: 'SANTA_NOTE',
            },
          });
          if (seeded) {
            effectiveRounds = [seeded];
          }
        } catch {
          // Ignore race condition or partial test mocks
        }
      }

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
          roundsCount: effectiveRounds.length,
        };
      }

      const rounds = effectiveRounds.map((round) => {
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

      const progressByType = new Map(
        (receivedAssignment?.miniGameProgresses ?? []).map((p) => [p.gameType, p]),
      );
      const miniGames = (['MEMORY', 'SAFE_LOCK', 'VIBE_QUIZ'] as DetectiveMiniGameType[]).map(
        (gameType) => {
          const p = progressByType.get(gameType);
          const unlock = computeMiniGameUnlock(
            gameType,
            receivedAssignment?.createdAt ?? null,
            group.guessCooldownHours,
            group.status,
          );
          return {
            gameType,
            completed: Boolean(p?.completed),
            isUnlocked: Boolean(p?.completed) || unlock.isUnlocked,
            unlockAt: p?.completed ? null : unlock.unlockAt,
            rewardText: p?.rewardText ?? null,
            alibiMemberId: p?.alibiMemberId ?? null,
            scratched: Boolean(p?.scratched),
            completedAt: p?.completedAt ? p.completedAt.toISOString() : null,
          };
        },
      );

      const mySantaAnswers = parseVibeAnswers(givenAssignment?.vibeProfile?.santaAnswers);
      const incomingSantaAnswers = parseVibeAnswers(receivedAssignment?.vibeProfile?.santaAnswers);
      const receiverVibeGuesses = parseVibeAnswers(receivedAssignment?.vibeProfile?.receiverGuesses);
      const vibeCompleted = Boolean(receiverVibeGuesses && incomingSantaAnswers);

      return {
        status: group.status,
        isOrganizer,
        guessAttemptsLimit: group.guessAttemptsLimit,
        guessUnlockDelayHours: group.guessUnlockDelayHours,
        guessCooldownHours: group.guessCooldownHours,
        attemptsUsed,
        attemptsRemaining,
        allGiftsReceived,
        giftsReceivedCount,
        giftsTotalCount,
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
        miniGames,
        vibe: {
          mySantaSubmitted: Boolean(mySantaAnswers),
          mySantaAnswers,
          santaVibeReady: Boolean(incomingSantaAnswers),
          receiverGuesses: receiverVibeGuesses,
          revealedSantaVibe: vibeCompleted ? incomingSantaAnswers : null,
          matchCount: vibeCompleted ? (receivedAssignment?.vibeProfile?.matchCount ?? null) : null,
        },
        suspectMarks: suspectMarks.map((m) => ({
          suspectMemberId: m.suspectMemberId,
          status: m.status as 'NEUTRAL' | 'SUSPECT' | 'RULED_OUT',
          note: m.note ?? null,
        })),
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

        const [receivedAssignment, existingGuesses, groupAssignments] = await Promise.all([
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
          tx.assignment.findMany({
            where: { groupId },
            select: { giftReceived: true },
          }),
        ]);

        if (!receivedAssignment) {
          throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
        }

        const allGiftsReceived =
          groupAssignments.length > 0 && groupAssignments.every((a) => a.giftReceived);
        if (!allGiftsReceived) {
          throw new AppError(
            400,
            'GIFTS_NOT_ALL_RECEIVED',
            'Точно проверить своего Тайного Санту можно только после того, как все участники получат подарки',
          );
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
          allGiftsReceived,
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

  // Complete a solo detective mini-game (MEMORY or SAFE_LOCK) to earn 1 soft non-spoiling clue
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/detective/minigames/complete',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const userLocale = normalizeLocale(request.currentUser!.locale);
      const groupId = request.params.id;
      const { gameType } = CompleteDetectiveMiniGameSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: {
          group: {
            include: {
              members: {
                include: { user: { select: { displayName: true } } },
              },
            },
          },
        },
      });

      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }
      if (myMember.group.status === 'OPEN') {
        throw new AppError(400, 'NOT_DRAWN', 'Mini-games unlock after the draw');
      }

      const receivedAssignment = await prisma.assignment.findUnique({
        where: { receiverMemberId: myMember.id },
        include: {
          giverMember: {
            include: { user: { select: { displayName: true } } },
          },
          miniGameProgresses: true,
        },
      });

      if (!receivedAssignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
      }

      const unlock = computeMiniGameUnlock(
        gameType,
        receivedAssignment.createdAt,
        myMember.group.guessCooldownHours,
        myMember.group.status,
      );
      if (!unlock.isUnlocked) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Эта мини-игра скоро откроется — подожди немного!',
        );
      }

      // Idempotent: if already completed, return the exact same reward without regenerating
      const existing = receivedAssignment.miniGameProgresses.find(
        (p) => p.gameType === gameType && p.completed,
      );
      if (existing) {
        return {
          gameType,
          completed: true,
          rewardText: existing.rewardText,
          alibiMemberId: existing.alibiMemberId,
          scratched: existing.scratched,
        };
      }

      let rewardText = '';
      let alibiMemberId: string | null = null;

      if (gameType === 'MEMORY') {
        rewardText = computeMemorySoftClue(
          receivedAssignment.giverMember.user.displayName,
          userLocale,
        );
      } else {
        const myGuesses = await prisma.santaGuess.findMany({
          where: { groupId, guesserMemberId: myMember.id },
          select: { guessedMemberId: true },
        });
        const alreadyEliminatedIds = new Set<string>([
          ...myGuesses.map((g) => g.guessedMemberId),
          ...receivedAssignment.miniGameProgresses
            .map((p) => p.alibiMemberId)
            .filter((id): id is string => Boolean(id)),
        ]);

        const allSuspects = myMember.group.members
          .filter((m) => m.id !== myMember.id)
          .map((m) => ({ id: m.id, displayName: m.user.displayName }));

        const reward = computeSafeLockSoftReward({
          giverMemberId: receivedAssignment.giverMemberId,
          giverDisplayName: receivedAssignment.giverMember.user.displayName,
          allSuspects,
          alreadyEliminatedIds,
          locale: userLocale,
        });
        rewardText = reward.rewardText;
        alibiMemberId = reward.alibiMemberId;
      }

      const saved = await prisma.detectiveMiniGameProgress.upsert({
        where: {
          assignmentId_gameType: {
            assignmentId: receivedAssignment.id,
            gameType,
          },
        },
        update: {
          completed: true,
          rewardText,
          alibiMemberId,
          completedAt: new Date(),
        },
        create: {
          assignmentId: receivedAssignment.id,
          gameType,
          completed: true,
          rewardText,
          alibiMemberId,
          scratched: false,
          completedAt: new Date(),
        },
      });

      return {
        gameType: saved.gameType,
        completed: saved.completed,
        rewardText: saved.rewardText,
        alibiMemberId: saved.alibiMemberId,
        scratched: saved.scratched,
      };
    },
  );

  // Mark a mini-game reward card as scratched off (frost erased)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/detective/minigames/scratch',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const { gameType } = ScratchMiniGameRewardSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const receivedAssignment = await prisma.assignment.findUnique({
        where: { receiverMemberId: myMember.id },
        select: { id: true },
      });
      if (!receivedAssignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
      }

      const existing = await prisma.detectiveMiniGameProgress.findUnique({
        where: {
          assignmentId_gameType: {
            assignmentId: receivedAssignment.id,
            gameType,
          },
        },
      });
      if (!existing || !existing.completed) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Mini-game reward is not unlocked yet');
      }

      await prisma.detectiveMiniGameProgress.update({
        where: { id: existing.id },
        data: { scratched: true },
      });

      return { ok: true, gameType, scratched: true };
    },
  );

  // Secret Santa submits their 5 vibe answers for their recipient's Vibe Quiz
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/detective/vibe/santa',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const { answers } = SubmitSantaVibeSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: { select: { status: true } } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }
      if (myMember.group.status === 'OPEN') {
        throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');
      }

      const givenAssignment = await prisma.assignment.findUnique({
        where: { giverMemberId: myMember.id },
        select: { id: true },
      });
      if (!givenAssignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
      }

      await prisma.detectiveVibeProfile.upsert({
        where: { assignmentId: givenAssignment.id },
        update: { santaAnswers: answers },
        create: {
          assignmentId: givenAssignment.id,
          santaAnswers: answers,
        },
      });

      return { ok: true, answers };
    },
  );

  // Receiver guesses their Secret Santa's 5 vibe answers to unlock Santa's Vibe Portrait
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/detective/vibe/guess',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const userLocale = normalizeLocale(request.currentUser!.locale);
      const groupId = request.params.id;
      const { guesses } = SubmitVibeGuessSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: { select: { status: true, guessCooldownHours: true } } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }
      if (myMember.group.status === 'OPEN') {
        throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');
      }

      const receivedAssignment = await prisma.assignment.findUnique({
        where: { receiverMemberId: myMember.id },
        include: { vibeProfile: true },
      });
      if (!receivedAssignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Assignment not found');
      }

      const unlock = computeMiniGameUnlock(
        'VIBE_QUIZ',
        receivedAssignment.createdAt,
        myMember.group.guessCooldownHours,
        myMember.group.status,
      );
      if (!unlock.isUnlocked) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Эта мини-игра скоро откроется — подожди немного!',
        );
      }

      const santaAnswers = parseVibeAnswers(receivedAssignment.vibeProfile?.santaAnswers);
      if (!santaAnswers) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Your Secret Santa has not filled out their vibe profile yet',
        );
      }

      // Idempotency: if receiver already completed Vibe Quiz, return their recorded result
      const existingReceiverGuesses = parseVibeAnswers(
        receivedAssignment.vibeProfile?.receiverGuesses,
      );
      if (existingReceiverGuesses) {
        const prevScore = receivedAssignment.vibeProfile?.matchCount ?? 0;
        const prevRewardText =
          userLocale === 'en'
            ? `Vibe Match: ${prevScore} / 5! Santa's vibe portrait is now unlocked.`
            : userLocale === 'kk'
              ? `Вайб сәйкестігі: ${prevScore} / 5! Аяз Атаңның вайб-портреті ашылды.`
              : `Совпадение вайба: ${prevScore} из 5! Вайб-портрет твоего Санты открыт.`;
        return {
          ok: true,
          matchCount: prevScore,
          revealedSantaVibe: santaAnswers,
          rewardText: prevRewardText,
        };
      }

      let matchCount = 0;
      for (const key of VIBE_QUESTION_KEYS) {
        if (santaAnswers[key] === guesses[key]) {
          matchCount += 1;
        }
      }

      const rewardText =
        userLocale === 'en'
          ? `Vibe Match: ${matchCount} / 5! Santa's vibe portrait is now unlocked.`
          : userLocale === 'kk'
            ? `Вайб сәйкестігі: ${matchCount} / 5! Аяз Атаңның вайб-портреті ашылды.`
            : `Совпадение вайба: ${matchCount} из 5! Вайб-портрет твоего Санты открыт.`;

      await prisma.$transaction([
        prisma.detectiveVibeProfile.update({
          where: { assignmentId: receivedAssignment.id },
          data: {
            receiverGuesses: guesses,
            matchCount,
          },
        }),
        prisma.detectiveMiniGameProgress.upsert({
          where: {
            assignmentId_gameType: {
              assignmentId: receivedAssignment.id,
              gameType: 'VIBE_QUIZ',
            },
          },
          update: {
            completed: true,
            rewardText,
            scratched: true,
            completedAt: new Date(),
          },
          create: {
            assignmentId: receivedAssignment.id,
            gameType: 'VIBE_QUIZ',
            completed: true,
            rewardText,
            scratched: true,
            completedAt: new Date(),
          },
        }),
      ]);

      return {
        ok: true,
        matchCount,
        revealedSantaVibe: santaAnswers,
        rewardText,
      };
    },
  );

  // Personal detective board: mark a suspect (NEUTRAL / SUSPECT / RULED_OUT) and save personal note
  app.put<{ Params: { id: string } }>(
    '/api/groups/:id/detective/board/mark',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const body = UpdateSuspectMarkSchema.parse(request.body);

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: {
          group: {
            include: { members: { select: { id: true } } },
          },
        },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }
      if (body.suspectMemberId === myMember.id) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Cannot mark yourself on the board');
      }
      if (!myMember.group.members.some((m) => m.id === body.suspectMemberId)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid suspect member');
      }

      const cleanNote =
        body.note === undefined ? undefined : body.note && body.note.trim() ? body.note.trim() : null;

      const saved = await prisma.detectiveSuspectMark.upsert({
        where: {
          groupId_ownerMemberId_suspectMemberId: {
            groupId,
            ownerMemberId: myMember.id,
            suspectMemberId: body.suspectMemberId,
          },
        },
        update: {
          status: body.status,
          ...(cleanNote !== undefined ? { note: cleanNote } : {}),
        },
        create: {
          groupId,
          ownerMemberId: myMember.id,
          suspectMemberId: body.suspectMemberId,
          status: body.status,
          note: cleanNote ?? null,
        },
      });

      return {
        suspectMemberId: saved.suspectMemberId,
        status: saved.status,
        note: saved.note,
      };
    },
  );
}
