import type { FastifyInstance } from 'fastify';
import {
  CreateWishlistItemSchema,
  UpdateWishlistItemSchema,
  UpdateWishlistSchema,
} from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { detectMarketplace } from '../marketplace/marketplace.service.js';

function computeFitsBudget(
  price: number | null | undefined,
  itemCurrency: string,
  groupBudget: number,
  groupCurrency: string,
): boolean | null {
  if (price === null || price === undefined) return null;
  if (itemCurrency !== groupCurrency) return null;
  return price <= groupBudget;
}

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
    const upserted = await prisma.wishlist.upsert({
      where: { memberId: member.id },
      update: {},
      create: { memberId: member.id },
      include: {
        items: { orderBy: { createdAt: 'desc' } },
      },
    });
    return { member, group: member.group, wishlist: upserted };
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
      const { group, wishlist } = await getMemberWithWishlist(
        request.params.id,
        request.currentUser!.id,
      );

      if (!group.allowAnonymousDelivery) {
        const triesToSetDelivery =
          body.needsDelivery === true ||
          Boolean(body.deliveryCity?.trim()) ||
          Boolean(body.deliveryProvider?.trim()) ||
          Boolean(body.pickupPointAddress?.trim()) ||
          Boolean(body.pickupPointNote?.trim());

        if (triesToSetDelivery) {
          throw new AppError(
            400,
            'DELIVERY_DISABLED',
            'Anonymous delivery is disabled for this group',
          );
        }
      }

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

      const itemCurrency = body.currency ?? group.currency;
      const fitsBudget = computeFitsBudget(
        body.price,
        itemCurrency,
        group.budgetAmount,
        group.currency,
      );

      const item = await prisma.wishlistItem.create({
        data: {
          wishlistId: wishlist.id,
          title: body.title,
          comment: body.comment ?? null,
          url: cleanUrl,
          imageUrl: cleanImage,
          price: body.price ?? null,
          currency: itemCurrency,
          marketplace,
          fitsBudget,
        },
      });

      return reply.status(201).send({ item });
    },
  );

  app.patch<{ Params: { id: string; itemId: string } }>(
    '/api/groups/:id/my-wishlist/items/:itemId',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = UpdateWishlistItemSchema.parse(request.body);
      const { member, group, wishlist } = await getMemberWithWishlist(
        request.params.id,
        request.currentUser!.id,
      );

      const existing = await prisma.wishlistItem.findUnique({
        where: { id: request.params.itemId },
        include: { wishlist: { select: { memberId: true } } },
      });

      if (!existing || existing.wishlistId !== wishlist.id || existing.wishlist.memberId !== member.id) {
        throw new AppError(404, 'ITEM_NOT_FOUND', 'Wishlist item not found');
      }

      const nextUrl =
        body.url !== undefined
          ? body.url && body.url.trim()
            ? body.url.trim()
            : null
          : existing.url;

      const nextImage =
        body.imageUrl !== undefined
          ? body.imageUrl && body.imageUrl.trim()
            ? body.imageUrl.trim()
            : null
          : existing.imageUrl;

      let nextMarketplace =
        body.marketplace !== undefined ? body.marketplace : existing.marketplace;

      if (body.marketplace === undefined && body.url !== undefined) {
        if (nextUrl) {
          try {
            nextMarketplace = detectMarketplace(new URL(nextUrl).hostname);
          } catch {
            nextMarketplace = 'other';
          }
        } else {
          nextMarketplace = null;
        }
      }

      const nextPrice = body.price !== undefined ? body.price : existing.price;
      const nextCurrency = body.currency !== undefined ? body.currency : existing.currency;
      const nextFitsBudget = computeFitsBudget(
        nextPrice,
        nextCurrency,
        group.budgetAmount,
        group.currency,
      );

      const item = await prisma.wishlistItem.update({
        where: { id: existing.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.comment !== undefined ? { comment: body.comment } : {}),
          url: nextUrl,
          imageUrl: nextImage,
          price: nextPrice,
          currency: nextCurrency,
          marketplace: nextMarketplace,
          fitsBudget: nextFitsBudget,
        },
      });

      return { item };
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
