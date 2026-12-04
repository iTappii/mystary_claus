import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { ThankYouSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { notifyUser } from '../notifications/notifications.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../../uploads');

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export async function registerRevealRoutes(app: FastifyInstance): Promise<void> {
  // Organizer triggers reveal on event day (or anytime for group celebration)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/reveal',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const group = await prisma.group.findUnique({
        where: { id: groupId },
        include: { members: { select: { userId: true } } },
      });

      if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      if (group.organizerId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the organizer can reveal Secret Santas');
      }
      if (group.status === 'OPEN') {
        throw new AppError(400, 'NOT_DRAWN', 'Сначала нужно провести жеребьёвку');
      }

      if (group.status !== 'REVEALED') {
        await prisma.group.update({
          where: { id: groupId },
          data: { status: 'REVEALED' },
        });

        await Promise.allSettled(
          group.members.map((m) =>
            notifyUser(m.userId, {
              type: 'REVEAL_AVAILABLE',
              title: `Раскрытие в «${group.title}» открыто! ✨`,
              body: 'Нажми, чтобы узнать, кто был твоим Тайным Сантой, и оставить благодарность с фото подарка!',
              linkUrl: `/groups/${groupId}?tab=reveal`,
            }),
          ),
        );
      }

      return { status: 'REVEALED' as const };
    },
  );

  // View full revealed chain (STRICTLY blocked unless status === 'REVEALED')
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/reveal',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const group = await prisma.group.findUnique({
        where: { id: groupId },
        include: {
          members: { select: { id: true, userId: true } },
          assignments: {
            include: {
              giverMember: {
                include: { user: { select: { id: true, displayName: true, avatarUrl: true } } },
              },
              receiverMember: {
                include: { user: { select: { id: true, displayName: true, avatarUrl: true } } },
              },
            },
          },
        },
      });

      if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      const isMember = group.members.some((m) => m.userId === userId);
      if (!isMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');

      if (group.status !== 'REVEALED') {
        throw new AppError(403, 'NOT_REVEALED', 'Раскрытие ещё не открыто');
      }

      const pairs = group.assignments.map((a) => ({
        id: a.id,
        giver: {
          displayName: a.giverMember.user.displayName,
          avatarUrl: a.giverMember.user.avatarUrl,
          isMe: a.giverMember.user.id === userId,
        },
        receiver: {
          displayName: a.receiverMember.user.displayName,
          avatarUrl: a.receiverMember.user.avatarUrl,
          isMe: a.receiverMember.user.id === userId,
        },
        thankYouText: a.thankYouText,
        thankYouPhotoUrl: a.thankYouPhotoUrl,
      }));

      const mySantaPair = pairs.find((p) => p.receiver.isMe) ?? null;

      return {
        mySanta: mySantaPair?.giver ?? null,
        myThankYou: mySantaPair
          ? {
              thankYouText: mySantaPair.thankYouText,
              thankYouPhotoUrl: mySantaPair.thankYouPhotoUrl,
            }
          : null,
        pairs,
      };
    },
  );

  // Receiver submits thank-you note + optional gift photo (multipart or JSON)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/my-incoming/thank-you',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: true },
      });
      if (!myMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');

      const assignment = await prisma.assignment.findUnique({
        where: { receiverMemberId: myMember.id },
        include: { giverMember: { select: { userId: true } } },
      });
      if (!assignment) throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');

      let thankYouText = '';
      let thankYouPhotoUrl: string | null = assignment.thankYouPhotoUrl;

      if (request.isMultipart()) {
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }

        for await (const part of request.parts()) {
          if (part.type === 'field' && part.fieldname === 'thankYouText') {
            thankYouText = String(part.value || '').trim();
          } else if (part.type === 'file' && part.fieldname === 'photo') {
            const ext = ALLOWED_IMAGE_MIME[part.mimetype];
            if (!ext) {
              throw new AppError(400, 'INVALID_FILE_TYPE', 'Разрешены только изображения JPG/PNG/WebP/GIF');
            }
            const fileName = `gift-${crypto.randomBytes(12).toString('hex')}${ext}`;
            const filePath = path.join(uploadsDir, fileName);
            await pipeline(part.file, fs.createWriteStream(filePath));
            thankYouPhotoUrl = `/uploads/${fileName}`;
          }
        }

        if (!thankYouText) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Напишите хотя бы пару слов благодарности');
        }
      } else {
        const parsed = ThankYouSchema.parse(request.body);
        thankYouText = parsed.thankYouText;
        if (parsed.thankYouPhotoUrl !== undefined) {
          thankYouPhotoUrl = parsed.thankYouPhotoUrl;
        }
      }

      const updated = await prisma.assignment.update({
        where: { id: assignment.id },
        data: {
          thankYouText,
          thankYouPhotoUrl,
          giftReceived: true,
          giftReceivedAt: assignment.giftReceivedAt ?? new Date(),
        },
      });

      await notifyUser(assignment.giverMember.userId, {
        type: 'THANK_YOU_RECEIVED',
        title: `Тебе прислали благодарность за подарок! 💝`,
        body: `В группе «${myMember.group.title}»: «${thankYouText.slice(0, 90)}»`,
        linkUrl: `/groups/${groupId}?tab=reveal`,
      });

      return {
        thankYouText: updated.thankYouText,
        thankYouPhotoUrl: updated.thankYouPhotoUrl,
      };
    },
  );
}
