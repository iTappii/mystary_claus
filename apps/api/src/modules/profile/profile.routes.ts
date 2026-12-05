import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { UpdateProfileSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { getIO } from '../../lib/socket.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { clearSessionCookie, serializeUser } from '../auth/auth.utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../../uploads');
const avatarsDir = path.join(uploadsDir, 'avatars');

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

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

async function deleteLocalUploadIfSafe(urlPath: string | null | undefined): Promise<void> {
  if (!urlPath || !urlPath.startsWith('/uploads/')) return;
  const relativePath = urlPath.slice('/uploads/'.length);
  if (!relativePath || relativePath.includes('..') || relativePath.includes('\\')) return;
  const resolved = path.resolve(uploadsDir, relativePath);
  if (!resolved.startsWith(`${uploadsDir}${path.sep}`)) return;
  await fs.promises.unlink(resolved).catch(() => {});
}

export async function registerProfileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/me', { preHandler: [requireAuth] }, async (request) => {
    return { user: serializeUser(request.currentUser!) };
  });

  app.patch('/api/me', { preHandler: [requireAuth] }, async (request) => {
    const body = UpdateProfileSchema.parse(request.body);
    const oldAvatarUrl = request.currentUser!.avatarUrl;

    const updated = await prisma.user.update({
      where: { id: request.currentUser!.id },
      data: {
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
        ...(body.locale !== undefined ? { locale: body.locale } : {}),
      },
    });

    if (body.avatarUrl !== undefined && oldAvatarUrl && oldAvatarUrl !== updated.avatarUrl) {
      await deleteLocalUploadIfSafe(oldAvatarUrl);
    }

    return { user: serializeUser(updated) };
  });

  // Upload custom profile avatar (multipart, max 5MB, JPEG/PNG/WebP/GIF with magic-byte check)
  app.post('/api/me/avatar', { preHandler: [requireAuth] }, async (request) => {
    if (!request.isMultipart()) {
      throw new AppError(400, 'INVALID_CONTENT_TYPE', 'Expected multipart/form-data upload');
    }

    const userId = request.currentUser!.id;
    const oldAvatarUrl = request.currentUser!.avatarUrl;

    if (!fs.existsSync(avatarsDir)) {
      fs.mkdirSync(avatarsDir, { recursive: true });
    }

    let uploadedFilePath: string | null = null;
    let newAvatarUrl: string | null = null;

    try {
      for await (const part of request.parts()) {
        if (part.type === 'file' && !uploadedFilePath) {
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
          let totalBytes = 0;
          for await (const chunk of part.file) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += buf.length;
            if (totalBytes > MAX_AVATAR_BYTES) {
              part.file.resume();
              throw new AppError(413, 'FILE_TOO_LARGE', 'Размер аватара не должен превышать 5 МБ');
            }
            chunks.push(buf);
          }

          if (part.file.truncated) {
            throw new AppError(413, 'FILE_TOO_LARGE', 'Размер аватара не должен превышать 5 МБ');
          }

          const fileBuffer = Buffer.concat(chunks);
          if (fileBuffer.length === 0 || !hasValidImageMagicBytes(fileBuffer, part.mimetype)) {
            throw new AppError(
              400,
              'INVALID_FILE_TYPE',
              'Файл не является корректным изображением JPG/PNG/WebP/GIF',
            );
          }

          const fileName = `avatar-${crypto.randomBytes(12).toString('hex')}${ext}`;
          const filePath = path.join(avatarsDir, fileName);
          await fs.promises.writeFile(filePath, fileBuffer);
          uploadedFilePath = filePath;
          newAvatarUrl = `/uploads/avatars/${fileName}`;
        } else if (part.type === 'file') {
          part.file.resume();
        }
      }

      if (!newAvatarUrl) {
        throw new AppError(400, 'FILE_REQUIRED', 'Файл аватара не передан');
      }

      const updated = await prisma.user.update({
        where: { id: userId },
        data: { avatarUrl: newAvatarUrl },
      });

      if (oldAvatarUrl && oldAvatarUrl !== newAvatarUrl) {
        await deleteLocalUploadIfSafe(oldAvatarUrl);
      }

      return { user: serializeUser(updated) };
    } catch (err) {
      if (uploadedFilePath) {
        await fs.promises.unlink(uploadedFilePath).catch(() => {});
      }
      throw err;
    }
  });

  // Delete account (mandatory privacy requirement)
  app.delete('/api/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.currentUser!.id;
    const oldAvatarUrl = request.currentUser!.avatarUrl;

    await prisma.$transaction(async (tx) => {
      // Remove sessions/tokens & notifications
      await tx.telegramAuthToken.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });

      // Remove memberships in OPEN groups (where user is not the organizer)
      await tx.groupMember.deleteMany({
        where: {
          userId,
          group: {
            status: 'OPEN',
            organizerId: { not: userId },
          },
        },
      });

      // Delete OPEN groups organized by this user
      await tx.group.deleteMany({
        where: {
          organizerId: userId,
          status: 'OPEN',
        },
      });

      // Transfer organizer role for any DRAWN groups organized by this user
      // to the earliest-joined non-deleted member so the group can still be revealed
      const drawnOrganizedGroups = await tx.group.findMany({
        where: {
          organizerId: userId,
          status: 'DRAWN',
        },
        include: {
          members: {
            where: {
              userId: { not: userId },
              user: { isDeleted: false },
            },
            orderBy: { joinedAt: 'asc' },
            take: 1,
            select: { userId: true },
          },
        },
      });

      for (const group of drawnOrganizedGroups) {
        const successor = group.members[0];
        if (successor) {
          await tx.group.update({
            where: { id: group.id },
            data: { organizerId: successor.userId },
          });
        }
      }

      // Check if user still participates in or organizes any DRAWN/REVEALED groups
      const remainingMemberships = await tx.groupMember.count({ where: { userId } });
      const remainingOrganized = await tx.group.count({ where: { organizerId: userId } });

      if (remainingMemberships === 0 && remainingOrganized === 0) {
        await tx.user.delete({ where: { id: userId } });
      } else {
        // Wipe ALL wishlist PII, wishlist items, and AI chat history for remaining memberships
        await tx.wishlistItem.deleteMany({
          where: { wishlist: { member: { userId } } },
        });
        await tx.aiChatMessage.deleteMany({
          where: { wishlist: { member: { userId } } },
        });
        await tx.wishlist.updateMany({
          where: { member: { userId } },
          data: {
            antiWishlist: null,
            sizes: null,
            notes: null,
            needsDelivery: false,
            deliveryCity: null,
            deliveryProvider: null,
            pickupPointAddress: null,
            pickupPointNote: null,
          },
        });

        // Anonymize user PII so drawn/revealed group chains stay intact for other participants
        await tx.user.update({
          where: { id: userId },
          data: {
            email: null,
            passwordHash: null,
            telegramId: null,
            telegramUsername: null,
            telegramChatId: null,
            displayName: 'Удалённый участник',
            avatarUrl: null,
            isDeleted: true,
            tokenVersion: { increment: 1 },
          },
        });
      }
    });

    await deleteLocalUploadIfSafe(oldAvatarUrl);

    getIO()?.in(`user:${userId}`).disconnectSockets(true);
    clearSessionCookie(reply);
    return reply.status(204).send();
  });
}
