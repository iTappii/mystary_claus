import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../auth/auth.middleware.js';

export async function registerNotificationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/notifications', { preHandler: [requireAuth] }, async (request) => {
    const userId = request.currentUser!.id;

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    return {
      unreadCount,
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        linkUrl: n.linkUrl,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  });

  app.patch<{ Params: { id: string } }>(
    '/api/notifications/:id/read',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      await prisma.notification.updateMany({
        where: { id: request.params.id, userId: request.currentUser!.id },
        data: { isRead: true },
      });
      return reply.status(204).send();
    },
  );

  app.patch('/api/notifications/read-all', { preHandler: [requireAuth] }, async (request, reply) => {
    await prisma.notification.updateMany({
      where: { userId: request.currentUser!.id, isRead: false },
      data: { isRead: true },
    });
    return reply.status(204).send();
  });
}
