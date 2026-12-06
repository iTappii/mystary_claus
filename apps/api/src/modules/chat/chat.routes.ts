import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ChatChannelEnum, SendAnonymousMessageSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { tBackend } from '../../lib/i18n.js';
import { emitToUser } from '../../lib/socket.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { notifyUser } from '../notifications/notifications.service.js';

const ChatHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z.string().trim().min(1).max(120).optional(),
});

const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;
const MESSAGES_PER_MINIGAME = 2;

async function getSantaChatQuota(
  assignmentId: string,
): Promise<{ allowed: number; used: number; remaining: number } | null> {
  const miniGameModel = (prisma as unknown as {
    detectiveMiniGameProgress?: {
      count: (args: { where: { assignmentId: string; completed: boolean } }) => Promise<number>;
    };
  }).detectiveMiniGameProgress;
  if (!miniGameModel?.count) {
    return null;
  }

  const [completedGames, used] = await Promise.all([
    miniGameModel.count({
      where: { assignmentId, completed: true },
    }),
    prisma.anonymousMessage.count({
      where: { assignmentId, senderRole: 'RECEIVER' },
    }),
  ]);
  const allowed = completedGames * MESSAGES_PER_MINIGAME;
  return {
    allowed,
    used,
    remaining: Math.max(0, allowed - used),
  };
}

export async function registerChatRoutes(app: FastifyInstance): Promise<void> {
  // Unread anonymous chat counts per channel (strictly never leaks giver IDs)
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/chat/unread',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: { select: { status: true } } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const [recipient, santa] = await Promise.all([
        prisma.anonymousMessage.count({
          where: {
            assignment: { groupId, giverMemberId: myMember.id },
            senderRole: 'RECEIVER',
            readByOther: false,
          },
        }),
        prisma.anonymousMessage.count({
          where: {
            assignment: { groupId, receiverMemberId: myMember.id },
            senderRole: 'GIVER',
            readByOther: false,
          },
        }),
      ]);

      return {
        recipient,
        santa,
        total: recipient + santa,
      };
    },
  );

  // Read messages in one of the 2 anonymous channels: "recipient" | "santa"
  app.get<{ Params: { id: string; channel: string }; Querystring: Record<string, unknown> }>(
    '/api/groups/:id/chat/:channel',
    { preHandler: [requireAuth] },
    async (request) => {
      const channel = ChatChannelEnum.parse(request.params.channel);
      const query = ChatHistoryQuerySchema.parse(request.query ?? {});
      const limit = query.limit ?? 100;
      const before = query.before;

      const userId = request.currentUser!.id;
      const userLocale = request.currentUser!.locale;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: { select: { status: true } } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      let assignmentId: string;
      let peer: { displayName: string; avatarUrl: string | null; isAnonymous: boolean };

      if (channel === 'recipient') {
        const assignment = await prisma.assignment.findUnique({
          where: { giverMemberId: myMember.id },
          include: {
            receiverMember: {
              include: { user: { select: { displayName: true, avatarUrl: true } } },
            },
          },
        });
        if (!assignment) {
          throw new AppError(400, 'NOT_DRAWN', 'Чат доступен после проведения жеребьёвки');
        }
        assignmentId = assignment.id;
        peer = {
          displayName: assignment.receiverMember.user.displayName,
          avatarUrl: assignment.receiverMember.user.avatarUrl,
          isAnonymous: false,
        };
      } else {
        const assignment = await prisma.assignment.findUnique({
          where: { receiverMemberId: myMember.id },
          select: { id: true },
        });
        if (!assignment) {
          throw new AppError(400, 'NOT_DRAWN', 'Чат доступен после проведения жеребьёвки');
        }
        assignmentId = assignment.id;
        peer = {
          displayName: tBackend(userLocale, 'chat.secretSantaName'),
          avatarUrl: '🎅',
          isAnonymous: true,
        };
      }

      let cursorFilter:
        | { createdAt: { lt: Date } }
        | { OR: [{ createdAt: { lt: Date } }, { createdAt: Date; id: { lt: string } }] }
        | undefined;

      if (before) {
        if (ISO_DATE_PREFIX.test(before)) {
          const parsedDate = new Date(before);
          if (!Number.isNaN(parsedDate.getTime())) {
            cursorFilter = { createdAt: { lt: parsedDate } };
          }
        }

        if (!cursorFilter) {
          const cursorMsg = await prisma.anonymousMessage.findFirst({
            where: { id: before, assignmentId },
            select: { id: true, createdAt: true },
          });
          if (!cursorMsg) {
            return {
              channel,
              peer,
              messages: [],
              hasMore: false,
            };
          }
          cursorFilter = {
            OR: [
              { createdAt: { lt: cursorMsg.createdAt } },
              { createdAt: cursorMsg.createdAt, id: { lt: cursorMsg.id } },
            ],
          };
        }
      }

      const rows = await prisma.anonymousMessage.findMany({
        where: {
          assignmentId,
          ...(cursorFilter ?? {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });

      const hasMore = rows.length > limit;
      const messages = (hasMore ? rows.slice(0, limit) : rows).reverse();

      if (!before) {
        const otherRole = channel === 'recipient' ? 'RECEIVER' : 'GIVER';
        await prisma.anonymousMessage.updateMany({
          where: {
            assignmentId,
            senderRole: otherRole,
            readByOther: false,
          },
          data: { readByOther: true },
        });
      }

      const myRole = channel === 'recipient' ? 'GIVER' : 'RECEIVER';
      const groupStatus = (myMember as { group?: { status?: string } }).group?.status;
      const santaQuota =
        channel === 'santa' && groupStatus !== 'REVEALED'
          ? await getSantaChatQuota(assignmentId)
          : null;

      return {
        channel,
        peer,
        hasMore,
        ...(santaQuota ? { santaQuota } : {}),
        messages: messages.map((m) => ({
          id: m.id,
          isMine: m.senderRole === myRole,
          senderRole: m.senderRole,
          text: m.text,
          createdAt: m.createdAt.toISOString(),
        })),
      };
    },
  );

  // Explicitly mark messages as read in an open channel (for live Socket.IO messages)
  app.post<{ Params: { id: string; channel: string } }>(
    '/api/groups/:id/chat/:channel/read',
    { preHandler: [requireAuth] },
    async (request) => {
      const channel = ChatChannelEnum.parse(request.params.channel);
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: { select: { status: true } } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const assignment =
        channel === 'recipient'
          ? await prisma.assignment.findUnique({
              where: { giverMemberId: myMember.id },
              select: { id: true },
            })
          : await prisma.assignment.findUnique({
              where: { receiverMemberId: myMember.id },
              select: { id: true },
            });

      if (!assignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Чат доступен после проведения жеребьёвки');
      }

      const otherRole = channel === 'recipient' ? 'RECEIVER' : 'GIVER';
      const updated = await prisma.anonymousMessage.updateMany({
        where: {
          assignmentId: assignment.id,
          senderRole: otherRole,
          readByOther: false,
        },
        data: { readByOther: true },
      });

      return {
        ok: true,
        markedRead: updated.count,
      };
    },
  );

  // Send a message in the anonymous chat
  app.post<{ Params: { id: string; channel: string } }>(
    '/api/groups/:id/chat/:channel',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const channel = ChatChannelEnum.parse(request.params.channel);
      const { text } = SendAnonymousMessageSchema.parse(request.body);
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: true },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const assignment =
        channel === 'recipient'
          ? await prisma.assignment.findUnique({
              where: { giverMemberId: myMember.id },
              include: { receiverMember: { select: { userId: true } } },
            })
          : await prisma.assignment.findUnique({
              where: { receiverMemberId: myMember.id },
              include: { giverMember: { select: { userId: true } } },
            });

      if (!assignment) {
        throw new AppError(400, 'NOT_DRAWN', 'Чат доступен после проведения жеребьёвки');
      }

      if (channel === 'santa' && myMember.group.status === 'DRAWN') {
        const quota = await getSantaChatQuota(assignment.id);
        if (quota && quota.remaining <= 0) {
          throw new AppError(
            403,
            'SANTA_CHAT_LIMIT',
            quota.allowed === 0
              ? 'Выиграй мини-игру, чтобы открыть 2 сообщения своему Тайному Санте!'
              : 'Лимит сообщений исчерпан — пройди следующую мини-игру, чтобы открыть ещё +2 сообщения!',
          );
        }
      }

      const senderRole = channel === 'recipient' ? 'GIVER' : 'RECEIVER';
      const targetUserId =
        channel === 'recipient' && 'receiverMember' in assignment
          ? assignment.receiverMember.userId
          : 'giverMember' in assignment
            ? assignment.giverMember.userId
            : null;

      const msg = await prisma.anonymousMessage.create({
        data: {
          assignmentId: assignment.id,
          senderRole,
          text,
        },
      });

      const dtoForSender = {
        id: msg.id,
        isMine: true,
        senderRole: msg.senderRole,
        text: msg.text,
        createdAt: msg.createdAt.toISOString(),
      };

      if (targetUserId) {
        const targetChannel = channel === 'recipient' ? 'santa' : 'recipient';
        emitToUser(targetUserId, 'chat:message', {
          groupId,
          channel: targetChannel,
          message: {
            id: msg.id,
            isMine: false,
            senderRole: msg.senderRole,
            text: msg.text,
            createdAt: msg.createdAt.toISOString(),
          },
        });

        const groupTitle = myMember.group.title;
        const preview = `${text.slice(0, 80)}${text.length > 80 ? '…' : ''}`;
        const notifType = channel === 'recipient' ? 'CHAT_FROM_SANTA' : 'CHAT_FROM_RECIPIENT';

        void notifyUser(targetUserId, (locale) => ({
          type: notifType,
          title: tBackend(
            locale,
            channel === 'recipient' ? 'notif.chatFromSanta.title' : 'notif.chatFromRecipient.title',
          ),
          body: tBackend(
            locale,
            channel === 'recipient' ? 'notif.chatFromSanta.body' : 'notif.chatFromRecipient.body',
            { groupTitle, preview },
          ),
          linkUrl: `/groups/${groupId}?tab=chat&channel=${targetChannel}`,
        })).catch((err) => {
          app.log.warn({ err, groupId, notifType }, '[Chat] Failed to send chat notification');
        });
      }

      return reply.status(201).send({ message: dtoForSender });
    },
  );
}
