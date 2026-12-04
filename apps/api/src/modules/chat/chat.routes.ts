import type { FastifyInstance } from 'fastify';
import { ChatChannelEnum, SendAnonymousMessageSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { emitToUser } from '../../lib/socket.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { notifyUser } from '../notifications/notifications.service.js';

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
  app.get<{ Params: { id: string; channel: string } }>(
    '/api/groups/:id/chat/:channel',
    { preHandler: [requireAuth] },
    async (request) => {
      const channel = ChatChannelEnum.parse(request.params.channel);
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      let assignmentId: string;
      let peer: { displayName: string; avatarUrl: string | null; isAnonymous: boolean };
      let messages: Array<{
        id: string;
        senderRole: 'GIVER' | 'RECEIVER';
        text: string;
        createdAt: Date;
      }>;

      if (channel === 'recipient') {
        const assignment = await prisma.assignment.findUnique({
          where: { giverMemberId: myMember.id },
          include: {
            receiverMember: {
              include: { user: { select: { displayName: true, avatarUrl: true } } },
            },
            messages: { orderBy: { createdAt: 'asc' } },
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
        messages = assignment.messages;
      } else {
        const assignment = await prisma.assignment.findUnique({
          where: { receiverMemberId: myMember.id },
          include: {
            messages: { orderBy: { createdAt: 'asc' } },
          },
        });
        if (!assignment) {
          throw new AppError(400, 'NOT_DRAWN', 'Чат доступен после проведения жеребьёвки');
        }
        assignmentId = assignment.id;
        peer = {
          displayName: 'Тайный Санта',
          avatarUrl: '🎅',
          isAnonymous: true,
        };
        messages = assignment.messages;
      }

      const otherRole = channel === 'recipient' ? 'RECEIVER' : 'GIVER';
      await prisma.anonymousMessage.updateMany({
        where: {
          assignmentId,
          senderRole: otherRole,
          readByOther: false,
        },
        data: { readByOther: true },
      });

      const myRole = channel === 'recipient' ? 'GIVER' : 'RECEIVER';

      return {
        channel,
        peer,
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

        await notifyUser(targetUserId, {
          type: channel === 'recipient' ? 'CHAT_FROM_SANTA' : 'CHAT_FROM_RECIPIENT',
          title:
            channel === 'recipient'
              ? `Тебе написал твой Тайный Санта!`
              : `Тебе написал твой получатель!`,
          body: `Новое сообщение в группе «${myMember.group.title}»: «${text.slice(0, 80)}${text.length > 80 ? '…' : ''}»`,
          linkUrl: `/groups/${groupId}?tab=chat&channel=${targetChannel}`,
        });
      }

      return reply.status(201).send({ message: dtoForSender });
    },
  );
}
