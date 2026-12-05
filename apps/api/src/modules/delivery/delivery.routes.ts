import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UpdateDeliverySchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { getDeliveryStatusLabel, tBackend } from '../../lib/i18n.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { notifyUser } from '../notifications/notifications.service.js';

const ToggleBooleanSchema = z.object({
  value: z.boolean().optional(),
});

export async function registerDeliveryRoutes(app: FastifyInstance): Promise<void> {
  // Giver marks gift as bought
  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id/my-assignment/bought',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = ToggleBooleanSchema.parse(request.body ?? {});
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: true },
      });
      if (!myMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');

      const assignment = await prisma.assignment.findUnique({
        where: { giverMemberId: myMember.id },
        include: { receiverMember: { select: { userId: true } } },
      });
      if (!assignment) throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');

      const nextValue = body.value ?? !assignment.giftBought;
      if (assignment.giftReceived && !nextValue) {
        throw new AppError(
          400,
          'ALREADY_RECEIVED',
          'Cannot unset gift bought status after the recipient confirmed receipt',
        );
      }

      const updated = await prisma.assignment.update({
        where: { id: assignment.id },
        data: {
          giftBought: nextValue,
          giftBoughtAt: nextValue ? new Date() : null,
        },
      });

      if (nextValue && !assignment.giftBought) {
        const groupTitle = myMember.group.title;
        void notifyUser(assignment.receiverMember.userId, (locale) => ({
          type: 'GIFT_BOUGHT',
          title: tBackend(locale, 'notif.giftBought.title'),
          body: tBackend(locale, 'notif.giftBought.body', { groupTitle }),
          linkUrl: `/groups/${groupId}`,
        })).catch((err) => {
          app.log.warn({ err, groupId }, '[Delivery] Failed to send GIFT_BOUGHT notification');
        });
      }

      return {
        giftBought: updated.giftBought,
        giftBoughtAt: updated.giftBoughtAt?.toISOString() ?? null,
      };
    },
  );

  // Giver updates anonymous PVZ delivery tracking / pickup code
  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id/my-assignment/delivery',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = UpdateDeliverySchema.parse(request.body);
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { group: true },
      });
      if (!myMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');

      if (!myMember.group.allowAnonymousDelivery) {
        throw new AppError(
          400,
          'DELIVERY_DISABLED',
          'Anonymous delivery is disabled for this group',
        );
      }

      const assignment = await prisma.assignment.findUnique({
        where: { giverMemberId: myMember.id },
        include: { receiverMember: { select: { userId: true } } },
      });
      if (!assignment) throw new AppError(400, 'NOT_DRAWN', 'Draw has not happened yet');

      if (assignment.giftReceived) {
        throw new AppError(
          400,
          'ALREADY_RECEIVED',
          'Cannot modify delivery status after the recipient confirmed receipt',
        );
      }

      if (body.deliveryStatus === 'DELIVERED') {
        throw new AppError(
          400,
          'INVALID_DELIVERY_TRANSITION',
          'Only the recipient can mark the gift as delivered by confirming receipt',
        );
      }

      const updated = await prisma.assignment.update({
        where: { id: assignment.id },
        data: {
          deliveryStatus: body.deliveryStatus,
          deliveryCarrier: body.deliveryCarrier ?? null,
          trackingCode: body.trackingCode ?? null,
          deliveryNote: body.deliveryNote ?? null,
          // Shipping implies gift has been bought
          ...(body.deliveryStatus === 'SHIPPED' || body.deliveryStatus === 'READY_FOR_PICKUP'
            ? { giftBought: true, giftBoughtAt: assignment.giftBoughtAt ?? new Date() }
            : {}),
        },
      });

      if (body.deliveryStatus !== 'NONE') {
        const groupTitle = myMember.group.title;
        const status = body.deliveryStatus;
        const trackingCode = body.trackingCode;

        void notifyUser(assignment.receiverMember.userId, (locale) => {
          const statusText = getDeliveryStatusLabel(locale, status);
          const trackingSuffix = trackingCode
            ? tBackend(locale, 'notif.deliveryUpdated.trackingSuffix', { trackingCode })
            : '';
          return {
            type: 'DELIVERY_UPDATED',
            title: tBackend(locale, 'notif.deliveryUpdated.title', { groupTitle }),
            body: tBackend(locale, 'notif.deliveryUpdated.body', {
              statusText,
              trackingSuffix,
            }),
            linkUrl: `/groups/${groupId}`,
          };
        }).catch((err) => {
          app.log.warn({ err, groupId }, '[Delivery] Failed to send DELIVERY_UPDATED notification');
        });
      }

      return {
        deliveryStatus: updated.deliveryStatus,
        deliveryCarrier: updated.deliveryCarrier,
        trackingCode: updated.trackingCode,
        deliveryNote: updated.deliveryNote,
        giftBought: updated.giftBought,
      };
    },
  );

  // Receiver inspects incoming gift status & anonymous PVZ code (NEVER exposes giver!)
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/my-incoming',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
      if (!myMember) throw new AppError(403, 'FORBIDDEN', 'Not a member of this group');

      const assignment = await prisma.assignment.findUnique({
        where: { receiverMemberId: myMember.id },
      });

      if (!assignment) {
        return { incoming: null };
      }

      return {
        incoming: {
          giftBought: assignment.giftBought,
          giftReceived: assignment.giftReceived,
          giftReceivedAt: assignment.giftReceivedAt?.toISOString() ?? null,
          deliveryStatus: assignment.deliveryStatus,
          deliveryCarrier: assignment.deliveryCarrier,
          trackingCode: assignment.trackingCode,
          deliveryNote: assignment.deliveryNote,
          thankYouText: assignment.thankYouText,
          thankYouPhotoUrl: assignment.thankYouPhotoUrl,
        },
      };
    },
  );

  // Receiver marks gift as received
  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id/my-incoming/received',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = ToggleBooleanSchema.parse(request.body ?? {});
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

      const nextValue = body.value ?? !assignment.giftReceived;
      const updated = await prisma.assignment.update({
        where: { id: assignment.id },
        data: {
          giftReceived: nextValue,
          giftReceivedAt: nextValue ? new Date() : null,
          ...(nextValue && assignment.deliveryStatus !== 'NONE'
            ? { deliveryStatus: 'DELIVERED' }
            : {}),
        },
      });

      if (nextValue && !assignment.giftReceived) {
        const groupTitle = myMember.group.title;
        void notifyUser(assignment.giverMember.userId, (locale) => ({
          type: 'GIFT_RECEIVED',
          title: tBackend(locale, 'notif.giftReceived.title'),
          body: tBackend(locale, 'notif.giftReceived.body', { groupTitle }),
          linkUrl: `/groups/${groupId}`,
        })).catch((err) => {
          app.log.warn({ err, groupId }, '[Delivery] Failed to send GIFT_RECEIVED notification');
        });
      }

      return {
        giftReceived: updated.giftReceived,
        giftReceivedAt: updated.giftReceivedAt?.toISOString() ?? null,
        deliveryStatus: updated.deliveryStatus,
      };
    },
  );
}
