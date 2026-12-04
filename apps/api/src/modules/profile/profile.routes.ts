import type { FastifyInstance } from 'fastify';
import { UpdateProfileSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { getIO } from '../../lib/socket.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { clearSessionCookie, serializeUser } from '../auth/auth.utils.js';

export async function registerProfileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/me', { preHandler: [requireAuth] }, async (request) => {
    return { user: serializeUser(request.currentUser!) };
  });

  app.patch('/api/me', { preHandler: [requireAuth] }, async (request) => {
    const body = UpdateProfileSchema.parse(request.body);

    const updated = await prisma.user.update({
      where: { id: request.currentUser!.id },
      data: {
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
        ...(body.locale !== undefined ? { locale: body.locale } : {}),
      },
    });

    return { user: serializeUser(updated) };
  });

  // Delete account (mandatory privacy requirement)
  app.delete('/api/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.currentUser!.id;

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

      // Check if user still participates in or organizes any DRAWN/REVEALED groups
      const remainingMemberships = await tx.groupMember.count({ where: { userId } });
      const remainingOrganized = await tx.group.count({ where: { organizerId: userId } });

      if (remainingMemberships === 0 && remainingOrganized === 0) {
        await tx.user.delete({ where: { id: userId } });
      } else {
        // Anonymize PII so drawn/revealed group chains stay intact for other participants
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
          },
        });
      }
    });

    getIO()?.in(`user:${userId}`).disconnectSockets(true);
    clearSessionCookie(reply);
    return reply.status(204).send();
  });
}
