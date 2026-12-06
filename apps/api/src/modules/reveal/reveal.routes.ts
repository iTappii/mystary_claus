import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { ThankYouSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { tBackend } from '../../lib/i18n.js';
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

function hasValidImageMagicBytes(buf: Buffer, mime: string): boolean {
  switch (mime) {
    case 'image/jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/png':
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    case 'image/gif': {
      if (buf.length < 6) return false;
      const header = buf.subarray(0, 6).toString('ascii');
      return header === 'GIF87a' || header === 'GIF89a';
    }
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

async function deleteLocalUploadIfSafe(urlPath: string | null): Promise<void> {
  if (!urlPath || !urlPath.startsWith('/uploads/')) return;
  const relativePath = urlPath.slice('/uploads/'.length);
  if (!relativePath || relativePath.includes('..') || relativePath.includes('\\')) return;
  const resolved = path.resolve(uploadsDir, relativePath);
  if (!resolved.startsWith(`${uploadsDir}${path.sep}`)) return;
  await fs.promises.unlink(resolved).catch(() => {});
}

/**
 * Orders assignments into contiguous circular chains (giverMemberId -> receiverMemberId),
 * starting with the current user's chain if present, and cleanly handling multiple disjoint cycles.
 */
function orderAssignmentsIntoChains<
  T extends {
    id: string;
    giverMemberId: string;
    receiverMemberId: string;
    giverMember: { user: { id: string } };
  },
>(assignments: T[], preferredUserId: string): T[] {
  if (assignments.length <= 1) return assignments;

  const byGiver = new Map<string, T>();
  for (const a of assignments) {
    byGiver.set(a.giverMemberId, a);
  }

  const visited = new Set<string>();
  const ordered: T[] = [];

  const traverseFrom = (start: T) => {
    let curr: T | undefined = start;
    while (curr && !visited.has(curr.id)) {
      visited.add(curr.id);
      ordered.push(curr);
      curr = byGiver.get(curr.receiverMemberId);
    }
  };

  const myStart = assignments.find((a) => a.giverMember.user.id === preferredUserId);
  if (myStart) {
    traverseFrom(myStart);
  }

  for (const a of assignments) {
    if (!visited.has(a.id)) {
      traverseFrom(a);
    }
  }

  return ordered;
}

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

      if (group.status === 'DRAWN') {
        const assignments = await prisma.assignment.findMany({
          where: { groupId },
          select: { giftReceived: true },
        });
        if (assignments.length === 0 || assignments.some((a) => !a.giftReceived)) {
          throw new AppError(
            400,
            'GIFTS_NOT_ALL_RECEIVED',
            'Раскрытие откроется, когда все участники отметят получение подарков',
          );
        }

        const claimed = await prisma.group.updateMany({
          where: { id: groupId, status: 'DRAWN' },
          data: { status: 'REVEALED' },
        });

        if (claimed.count === 1) {
          const groupTitle = group.title;
          void Promise.allSettled(
            group.members.map((m) =>
              notifyUser(m.userId, (locale) => ({
                type: 'REVEAL_AVAILABLE',
                title: tBackend(locale, 'notif.revealAvailable.title', { groupTitle }),
                body: tBackend(locale, 'notif.revealAvailable.body'),
                linkUrl: `/groups/${groupId}?tab=reveal`,
              })),
            ),
          );
        }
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

      const orderedAssignments = orderAssignmentsIntoChains(group.assignments, userId);

      const pairs = orderedAssignments.map((a) => ({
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

      const oldPhotoUrl = assignment.thankYouPhotoUrl;
      let thankYouText = '';
      let thankYouPhotoUrl: string | null = assignment.thankYouPhotoUrl;
      let uploadedFilePath: string | null = null;

      try {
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
                part.file.resume();
                throw new AppError(
                  400,
                  'INVALID_FILE_TYPE',
                  'Разрешены только изображения JPG/PNG/WebP/GIF',
                );
              }
              const chunks: Buffer[] = [];
              for await (const chunk of part.file) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
              }
              if (part.file.truncated) {
                throw new AppError(413, 'FILE_TOO_LARGE', 'Размер фото не должен превышать 5 МБ');
              }
              const fileBuffer = Buffer.concat(chunks);
              if (!hasValidImageMagicBytes(fileBuffer, part.mimetype)) {
                throw new AppError(
                  400,
                  'INVALID_FILE_TYPE',
                  'Файл не является корректным изображением JPG/PNG/WebP/GIF',
                );
              }
              const fileName = `gift-${crypto.randomBytes(12).toString('hex')}${ext}`;
              const filePath = path.join(uploadsDir, fileName);
              await fs.promises.writeFile(filePath, fileBuffer);
              uploadedFilePath = filePath;
              thankYouPhotoUrl = `/uploads/${fileName}`;
            } else if (part.type === 'file') {
              part.file.resume();
            }
          }

          if (!thankYouText) {
            throw new AppError(400, 'VALIDATION_ERROR', 'Напишите хотя бы пару слов благодарности');
          }
          if (thankYouText.length > 1500) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Текст благодарности слишком длинный (максимум 1500 символов)',
            );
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
            ...(assignment.deliveryStatus !== 'NONE' ? { deliveryStatus: 'DELIVERED' } : {}),
          },
        });

        // Clean up old local photo if it was replaced or cleared
        if (oldPhotoUrl && oldPhotoUrl !== thankYouPhotoUrl) {
          await deleteLocalUploadIfSafe(oldPhotoUrl);
        }

        const groupTitle = myMember.group.title;
        const preview = thankYouText.slice(0, 90);
        const linkUrl =
          myMember.group.status === 'REVEALED'
            ? `/groups/${groupId}?tab=reveal`
            : `/groups/${groupId}?tab=recipient`;

        void notifyUser(assignment.giverMember.userId, (locale) => ({
          type: 'THANK_YOU_RECEIVED',
          title: tBackend(locale, 'notif.thankYouReceived.title'),
          body: tBackend(locale, 'notif.thankYouReceived.body', {
            groupTitle,
            preview,
          }),
          linkUrl,
        })).catch((err) => {
          app.log.warn({ err, groupId }, '[Reveal] Failed to send THANK_YOU_RECEIVED notification');
        });

        return {
          thankYouText: updated.thankYouText,
          thankYouPhotoUrl: updated.thankYouPhotoUrl,
        };
      } catch (err) {
        if (uploadedFilePath) {
          await fs.promises.unlink(uploadedFilePath).catch(() => {});
        }
        throw err;
      }
    },
  );
}
