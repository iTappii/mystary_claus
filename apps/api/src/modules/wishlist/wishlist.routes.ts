import type { FastifyInstance } from 'fastify';
import { CreateWishlistItemSchema, UpdateWishlistSchema } from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { detectMarketplace } from '../marketplace/marketplace.service.js';

async function getMemberWithWishlist(groupId: string, userId: string) {
  const member = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
    include: {
      group: true,
      wishlist: {
        include: {
          items: { orderBy: { createdAt: 'desc' } },
        },
      },
    },
  });

  if (!member) {
    throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
  }

  if (!member.wishlist) {
    const created = await prisma.wishlist.create({
      data: { memberId: member.id },
      include: { items: true },
    });
    return { member, group: member.group, wishlist: created };
  }

  return { member, group: member.group, wishlist: member.wishlist };
}

export async function registerWishlistRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/my-wishlist',
    { preHandler: [requireAuth] },
    async (request) => {
      const { group, wishlist } = await getMemberWithWishlist(
        request.params.id,
        request.currentUser!.id,
      );

      return {
        budgetAmount: group.budgetAmount,
        currency: group.currency,
        allowAnonymousDelivery: group.allowAnonymousDelivery,
        wishlist,
      };
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id/my-wishlist',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = UpdateWishlistSchema.parse(request.body);
      const { wishlist } = await getMemberWithWishlist(
        request.params.id,
        request.currentUser!.id,
      );

      const updated = await prisma.wishlist.update({
        where: { id: wishlist.id },
        data: {
          ...(body.antiWishlist !== undefined ? { antiWishlist: body.antiWishlist } : {}),
          ...(body.sizes !== undefined ? { sizes: body.sizes } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          ...(body.needsDelivery !== undefined ? { needsDelivery: body.needsDelivery } : {}),
          ...(body.deliveryCity !== undefined ? { deliveryCity: body.deliveryCity } : {}),
          ...(body.deliveryProvider !== undefined
            ? { deliveryProvider: body.deliveryProvider }
            : {}),
          ...(body.pickupPointAddress !== undefined
            ? { pickupPointAddress: body.pickupPointAddress }
            : {}),
          ...(body.pickupPointNote !== undefined ? { pickupPointNote: body.pickupPointNote } : {}),
        },
        include: { items: { orderBy: { createdAt: 'desc' } } },
      });

      return { wishlist: updated };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/my-wishlist/items',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const body = CreateWishlistItemSchema.parse(request.body);
      const { group, wishlist } = await getMemberWithWishlist(
        request.params.id,
        request.currentUser!.id,
      );

      const cleanUrl = body.url && body.url.trim() ? body.url.trim() : null;
      const cleanImage = body.imageUrl && body.imageUrl.trim() ? body.imageUrl.trim() : null;
      let marketplace = body.marketplace ?? null;
      if (!marketplace && cleanUrl) {
        try {
          marketplace = detectMarketplace(new URL(cleanUrl).hostname);
        } catch {
          marketplace = 'other';
        }
      }

      const fitsBudget =
        body.price !== null && body.price !== undefined
          ? body.price <= group.budgetAmount
          : null;

      const item = await prisma.wishlistItem.create({
        data: {
          wishlistId: wishlist.id,
          title: body.title,
          comment: body.comment ?? null,
          url: cleanUrl,
          imageUrl: cleanImage,
          price: body.price ?? null,
          currency: body.currency ?? group.currency,
          marketplace,
          fitsBudget,
        },
      });

      return reply.status(201).send({ item });
    },
  );

  app.delete<{ Params: { id: string; itemId: string } }>(
    '/api/groups/:id/my-wishlist/items/:itemId',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const { wishlist } = await getMemberWithWishlist(
        request.params.id,
        request.currentUser!.id,
      );

      await prisma.wishlistItem.deleteMany({
        where: {
          id: request.params.itemId,
          wishlistId: wishlist.id,
        },
      });

      return reply.status(204).send();
    },
  );
}
