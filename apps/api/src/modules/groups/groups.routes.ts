import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import {
  CreateExclusionSchema,
  CreateGroupSchema,
  JoinGroupSchema,
  TriggerDrawSchema,
  UpdateGroupSchema,
} from '@mystery-claus/shared';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { tBackend } from '../../lib/i18n.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { executeGroupDraw } from '../draw/draw.service.js';
import { removeMemberAndHealDraw } from '../draw/dropout.service.js';
import { notifyUser } from '../notifications/notifications.service.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(): string {
  let code = 'MC-';
  for (let i = 0; i < 5; i++) {
    code += INVITE_ALPHABET[crypto.randomInt(0, INVITE_ALPHABET.length)];
  }
  return code;
}

function isPrismaUniqueViolation(err: unknown): boolean {
  return (
    (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
    (typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: unknown }).code === 'P2002')
  );
}

export interface SafeGroupMemberDto {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  isOrganizer: boolean;
  hasWishlist: boolean;
  joinedAt: string;
  // Organizer-only per-member progress flags (omitted for non-organizers to prevent timing correlation)
  hasBoughtGift?: boolean;
  hasReceivedGift?: boolean;
}

/**
 * Pure serializer enforcing strict anonymity:
 * Never includes giverMemberId, receiverMemberId, or assignment IDs for other members.
 */
export function serializeGroupForMember(
  group: {
    id: string;
    title: string;
    inviteCode: string;
    budgetAmount: number;
    currency: string;
    drawAt: Date;
    eventDate: Date;
    allowAnonymousDelivery: boolean;
    status: string;
    organizerId: string;
    createdAt: Date;
    members: Array<{
      id: string;
      userId: string;
      joinedAt: Date;
      user: { displayName: string; avatarUrl: string | null };
      wishlist: {
        antiWishlist: string | null;
        sizes: string | null;
        notes: string | null;
        items: Array<{ id: string }>;
      } | null;
      givenAssignment: { giftBought: boolean } | null;
      receivedAssignment: { giftReceived: boolean } | null;
    }>;
  },
  currentUserId: string,
) {
  const myMember = group.members.find((m) => m.userId === currentUserId);
  const isOrganizer = group.organizerId === currentUserId;

  const boughtCount = group.members.filter((m) => Boolean(m.givenAssignment?.giftBought)).length;
  const receivedCount = group.members.filter((m) =>
    Boolean(m.receivedAssignment?.giftReceived),
  ).length;

  const members: SafeGroupMemberDto[] = group.members.map((m) => {
    const hasWishlist = Boolean(
      m.wishlist &&
        (m.wishlist.items.length > 0 ||
          m.wishlist.antiWishlist?.trim() ||
          m.wishlist.sizes?.trim() ||
          m.wishlist.notes?.trim()),
    );

    return {
      id: m.id,
      userId: m.userId,
      displayName: m.user.displayName,
      avatarUrl: m.user.avatarUrl,
      isOrganizer: m.userId === group.organizerId,
      hasWishlist,
      joinedAt: m.joinedAt.toISOString(),
      ...(isOrganizer
        ? {
            hasBoughtGift: Boolean(m.givenAssignment?.giftBought),
            hasReceivedGift: Boolean(m.receivedAssignment?.giftReceived),
          }
        : {}),
    };
  });

  return {
    id: group.id,
    title: group.title,
    inviteCode: group.inviteCode,
    budgetAmount: group.budgetAmount,
    currency: group.currency,
    drawAt: group.drawAt.toISOString(),
    eventDate: group.eventDate.toISOString(),
    allowAnonymousDelivery: group.allowAnonymousDelivery,
    status: group.status,
    isOrganizer,
    myMemberId: myMember?.id ?? null,
    createdAt: group.createdAt.toISOString(),
    members,
    progress: {
      total: members.length,
      bought: boughtCount,
      received: receivedCount,
    },
  };
}

export async function registerGroupRoutes(app: FastifyInstance): Promise<void> {
  // List all groups for current user
  app.get('/api/groups', { preHandler: [requireAuth] }, async (request) => {
    const userId = request.currentUser!.id;
    const memberships = await prisma.groupMember.findMany({
      where: { userId },
      orderBy: { joinedAt: 'desc' },
      include: {
        group: {
          include: {
            _count: { select: { members: true } },
          },
        },
      },
    });

    return {
      groups: memberships.map((m) => ({
        id: m.group.id,
        title: m.group.title,
        inviteCode: m.group.inviteCode,
        budgetAmount: m.group.budgetAmount,
        currency: m.group.currency,
        drawAt: m.group.drawAt.toISOString(),
        eventDate: m.group.eventDate.toISOString(),
        status: m.group.status,
        isOrganizer: m.group.organizerId === userId,
        memberCount: m.group._count.members,
      })),
    };
  });

  // Create a new Secret Santa group
  app.post('/api/groups', { preHandler: [requireAuth] }, async (request, reply) => {
    const body = CreateGroupSchema.parse(request.body);
    const userId = request.currentUser!.id;

    const drawAtDate = new Date(body.drawAt);
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    if (drawAtDate < fiveMinutesAgo) {
      throw new AppError(
        400,
        'INVALID_DATES',
        'Draw date cannot be more than 5 minutes in the past',
      );
    }

    const eventDate = new Date(body.eventDate);

    let createdGroup = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const inviteCode = generateInviteCode();
      try {
        createdGroup = await prisma.group.create({
          data: {
            title: body.title,
            inviteCode,
            budgetAmount: body.budgetAmount,
            currency: body.currency,
            drawAt: drawAtDate,
            eventDate,
            allowAnonymousDelivery: body.allowAnonymousDelivery,
            organizerId: userId,
            members: {
              create: {
                userId,
                wishlist: { create: {} },
              },
            },
          },
          include: {
            members: {
              include: {
                user: { select: { displayName: true, avatarUrl: true } },
                wishlist: { include: { items: { select: { id: true } } } },
                givenAssignment: { select: { giftBought: true } },
                receivedAssignment: { select: { giftReceived: true } },
              },
            },
          },
        });
        break;
      } catch (err) {
        if (isPrismaUniqueViolation(err) && attempt < 5) {
          continue;
        }
        throw err;
      }
    }

    if (!createdGroup) {
      throw new AppError(
        500,
        'INVITE_CODE_GENERATION_FAILED',
        'Failed to generate unique invite code',
      );
    }

    return reply.status(201).send({
      group: serializeGroupForMember(createdGroup, userId),
    });
  });

  // Join group by invite code (locked with FOR UPDATE to prevent races with draw)
  app.post('/api/groups/join', { preHandler: [requireAuth] }, async (request) => {
    const { inviteCode } = JoinGroupSchema.parse(request.body);
    const normalizedCode = inviteCode.trim().toUpperCase();
    const userId = request.currentUser!.id;

    try {
      return await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Group" WHERE "inviteCode" = ${normalizedCode} FOR UPDATE
        `;

        if (locked.length === 0) {
          throw new AppError(404, 'GROUP_NOT_FOUND', 'Группа с таким кодом не найдена');
        }

        const group = await tx.group.findUnique({
          where: { id: locked[0].id },
        });

        if (!group) {
          throw new AppError(404, 'GROUP_NOT_FOUND', 'Группа с таким кодом не найдена');
        }

        const existingMember = await tx.groupMember.findUnique({
          where: { groupId_userId: { groupId: group.id, userId } },
        });

        if (existingMember) {
          return { groupId: group.id, alreadyMember: true };
        }

        if (group.status !== 'OPEN') {
          throw new AppError(
            400,
            'GROUP_CLOSED',
            'Жеребьёвка в этой группе уже прошла — вступление закрыто',
          );
        }

        if (new Date() > group.drawAt) {
          throw new AppError(
            400,
            'JOIN_DEADLINE_PASSED',
            'Срок присоединения к группе истёк',
          );
        }

        await tx.groupMember.create({
          data: {
            groupId: group.id,
            userId,
            wishlist: { create: {} },
          },
        });

        // Reset auto-draw failure flag so scheduler can retry/notify if a future auto-draw runs
        if (group.drawFailureNotifiedAt !== null) {
          await tx.group.update({
            where: { id: group.id },
            data: { drawFailureNotifiedAt: null },
          });
        }

        return { groupId: group.id, alreadyMember: false };
      });
    } catch (err) {
      if (isPrismaUniqueViolation(err)) {
        const group = await prisma.group.findUnique({
          where: { inviteCode: normalizedCode },
          select: { id: true },
        });
        if (group) {
          return { groupId: group.id, alreadyMember: true };
        }
        throw new AppError(409, 'ALREADY_MEMBER', 'Already a member of this group');
      }
      throw err;
    }
  });

  // Group details (strict anonymity — never leaks pairs!)
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const group = await prisma.group.findUnique({
        where: { id: groupId },
        include: {
          members: {
            orderBy: { joinedAt: 'asc' },
            include: {
              user: { select: { displayName: true, avatarUrl: true } },
              wishlist: { include: { items: { select: { id: true } } } },
              givenAssignment: { select: { giftBought: true } },
              receivedAssignment: { select: { giftReceived: true } },
            },
          },
        },
      });

      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      }

      const isMember = group.members.some((m) => m.userId === userId);
      if (!isMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      return { group: serializeGroupForMember(group, userId) };
    },
  );

  // Update group settings (organizer only, before draw; locked with FOR UPDATE)
  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = UpdateGroupSchema.parse(request.body);
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const updated = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

        const group = await tx.group.findUnique({ where: { id: groupId } });
        if (!group) {
          throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
        }
        if (group.organizerId !== userId) {
          throw new AppError(403, 'FORBIDDEN', 'Only the organizer can update group settings');
        }
        if (group.status !== 'OPEN') {
          throw new AppError(
            400,
            'GROUP_CLOSED',
            'Group settings cannot be modified after the draw',
          );
        }

        const nextDrawAt = body.drawAt ? new Date(body.drawAt) : group.drawAt;
        const nextEventDate = body.eventDate ? new Date(body.eventDate) : group.eventDate;
        if (nextEventDate < nextDrawAt) {
          throw new AppError(400, 'INVALID_DATES', 'Event date must be on or after draw date');
        }

        const drawAtChanged =
          body.drawAt !== undefined && nextDrawAt.getTime() !== group.drawAt.getTime();
        const budgetOrCurrencyChanged =
          (body.budgetAmount !== undefined && body.budgetAmount !== group.budgetAmount) ||
          (body.currency !== undefined && body.currency !== group.currency);

        const nextGroup = await tx.group.update({
          where: { id: groupId },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.budgetAmount !== undefined ? { budgetAmount: body.budgetAmount } : {}),
            ...(body.currency !== undefined ? { currency: body.currency } : {}),
            ...(body.drawAt !== undefined ? { drawAt: nextDrawAt } : {}),
            ...(drawAtChanged ? { drawFailureNotifiedAt: null } : {}),
            ...(body.eventDate !== undefined ? { eventDate: nextEventDate } : {}),
            ...(body.allowAnonymousDelivery !== undefined
              ? { allowAnonymousDelivery: body.allowAnonymousDelivery }
              : {}),
          },
          include: {
            members: {
              orderBy: { joinedAt: 'asc' },
              include: {
                user: { select: { displayName: true, avatarUrl: true } },
                wishlist: { include: { items: { select: { id: true } } } },
                givenAssignment: { select: { giftBought: true } },
                receivedAssignment: { select: { giftReceived: true } },
              },
            },
          },
        });

        if (budgetOrCurrencyChanged) {
          const newBudget = nextGroup.budgetAmount;
          const newCurrency = nextGroup.currency;
          const groupWishlistFilter = { wishlist: { member: { groupId } } };

          await tx.wishlistItem.updateMany({
            where: {
              ...groupWishlistFilter,
              OR: [{ price: null }, { currency: { not: newCurrency } }],
            },
            data: { fitsBudget: null },
          });

          await tx.wishlistItem.updateMany({
            where: {
              ...groupWishlistFilter,
              currency: newCurrency,
              price: { lte: newBudget },
            },
            data: { fitsBudget: true },
          });

          await tx.wishlistItem.updateMany({
            where: {
              ...groupWishlistFilter,
              currency: newCurrency,
              price: { gt: newBudget },
            },
            data: { fitsBudget: false },
          });
        }

        return nextGroup;
      });

      return { group: serializeGroupForMember(updated, userId) };
    },
  );

  // Delete group (organizer only, strictly while status === OPEN)
  app.delete<{ Params: { id: string } }>(
    '/api/groups/:id',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

        const group = await tx.group.findUnique({ where: { id: groupId } });
        if (!group) {
          throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
        }
        if (group.organizerId !== userId) {
          throw new AppError(403, 'FORBIDDEN', 'Only the organizer can delete this group');
        }
        if (group.status !== 'OPEN') {
          throw new AppError(
            400,
            'GROUP_CLOSED',
            'Cannot delete a group after the draw has completed',
          );
        }

        await tx.group.delete({ where: { id: groupId } });
      });

      return reply.status(204).send();
    },
  );

  // Leave group (non-organizer member; if DRAWN, automatically heals pairs so nobody loses their gift!)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/leave',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

        const group = await tx.group.findUnique({ where: { id: groupId } });
        if (!group) {
          throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
        }

        const member = await tx.groupMember.findUnique({
          where: { groupId_userId: { groupId, userId } },
        });
        if (!member) {
          throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
        }
        if (group.organizerId === userId) {
          throw new AppError(
            400,
            'ORGANIZER_CANNOT_LEAVE',
            'Organizer cannot leave their own group',
          );
        }
        if (group.status === 'REVEALED') {
          throw new AppError(400, 'GROUP_CLOSED', 'Cannot leave a group after the reveal');
        }

        if (group.status === 'DRAWN') {
          const heal = await removeMemberAndHealDraw(tx, groupId, member.id);
          return { groupTitle: group.title, reassignedUserIds: heal.reassignedGiverUserIds };
        }

        await tx.groupMember.delete({ where: { id: member.id } });
        return { groupTitle: group.title, reassignedUserIds: [] as string[] };
      });

      if (outcome.reassignedUserIds.length > 0) {
        void Promise.allSettled(
          outcome.reassignedUserIds.map((uid) =>
            notifyUser(uid, (locale) => ({
              type: 'DRAW_COMPLETED',
              title: tBackend(locale, 'notif.dropoutReassigned.title', {
                groupTitle: outcome.groupTitle,
              }),
              body: tBackend(locale, 'notif.dropoutReassigned.body'),
              linkUrl: `/groups/${groupId}?tab=recipient`,
            })),
          ),
        );
      }

      return reply.status(204).send();
    },
  );

  // Remove member (organizer only; if DRAWN, automatically heals pairs by similar wishlist / orphaned receiver!)
  app.delete<{ Params: { id: string; memberId: string } }>(
    '/api/groups/:id/members/:memberId',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const { id: groupId, memberId } = request.params;

      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

        const group = await tx.group.findUnique({ where: { id: groupId } });
        if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
        if (group.organizerId !== userId) {
          throw new AppError(403, 'FORBIDDEN', 'Only the organizer can remove members');
        }
        if (group.status === 'REVEALED') {
          throw new AppError(400, 'GROUP_CLOSED', 'Cannot remove members after the reveal');
        }

        const member = await tx.groupMember.findUnique({ where: { id: memberId } });
        if (!member || member.groupId !== groupId) {
          throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found');
        }
        if (member.userId === group.organizerId) {
          throw new AppError(400, 'CANNOT_REMOVE_ORGANIZER', 'Organizer cannot remove themselves');
        }

        if (group.status === 'DRAWN') {
          const heal = await removeMemberAndHealDraw(tx, groupId, memberId);
          return { groupTitle: group.title, reassignedUserIds: heal.reassignedGiverUserIds };
        }

        await tx.groupMember.delete({ where: { id: memberId } });
        return { groupTitle: group.title, reassignedUserIds: [] as string[] };
      });

      if (outcome.reassignedUserIds.length > 0) {
        void Promise.allSettled(
          outcome.reassignedUserIds.map((uid) =>
            notifyUser(uid, (locale) => ({
              type: 'DRAW_COMPLETED',
              title: tBackend(locale, 'notif.dropoutReassigned.title', {
                groupTitle: outcome.groupTitle,
              }),
              body: tBackend(locale, 'notif.dropoutReassigned.body'),
              linkUrl: `/groups/${groupId}?tab=recipient`,
            })),
          ),
        );
      }

      return reply.status(204).send();
    },
  );

  // Exclusions (organizer only)
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/exclusions',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const group = await prisma.group.findUnique({ where: { id: groupId } });
      if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
      if (group.organizerId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Only the organizer can view exclusions');
      }

      const exclusions = await prisma.exclusion.findMany({
        where: { groupId },
        include: {
          fromMember: { include: { user: { select: { displayName: true, avatarUrl: true } } } },
          toMember: { include: { user: { select: { displayName: true, avatarUrl: true } } } },
        },
      });

      return {
        exclusions: exclusions.map((e) => ({
          id: e.id,
          fromMemberId: e.fromMemberId,
          toMemberId: e.toMemberId,
          fromName: e.fromMember.user.displayName,
          toName: e.toMember.user.displayName,
        })),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/exclusions',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;
      const body = CreateExclusionSchema.parse(request.body);

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

        const group = await tx.group.findUnique({
          where: { id: groupId },
          include: { members: { select: { id: true } } },
        });
        if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
        if (group.organizerId !== userId) {
          throw new AppError(403, 'FORBIDDEN', 'Only the organizer can manage exclusions');
        }
        if (group.status !== 'OPEN') {
          throw new AppError(400, 'GROUP_CLOSED', 'Exclusions cannot be modified after the draw');
        }

        const memberSet = new Set(group.members.map((m) => m.id));
        if (!memberSet.has(body.fromMemberId) || !memberSet.has(body.toMemberId)) {
          throw new AppError(400, 'INVALID_MEMBER', 'Both members must belong to this group');
        }

        const pairsToCreate = [{ fromMemberId: body.fromMemberId, toMemberId: body.toMemberId }];
        if (body.mutual) {
          pairsToCreate.push({ fromMemberId: body.toMemberId, toMemberId: body.fromMemberId });
        }

        await tx.exclusion.createMany({
          data: pairsToCreate.map((p) => ({
            groupId,
            fromMemberId: p.fromMemberId,
            toMemberId: p.toMemberId,
          })),
          skipDuplicates: true,
        });

        if (group.drawFailureNotifiedAt !== null) {
          await tx.group.update({
            where: { id: groupId },
            data: { drawFailureNotifiedAt: null },
          });
        }
      });

      return reply.status(201).send({ ok: true });
    },
  );

  app.delete<{ Params: { id: string; exclusionId: string } }>(
    '/api/groups/:id/exclusions/:exclusionId',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const { id: groupId, exclusionId } = request.params;

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

        const group = await tx.group.findUnique({ where: { id: groupId } });
        if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
        if (group.organizerId !== userId) {
          throw new AppError(403, 'FORBIDDEN', 'Only the organizer can manage exclusions');
        }
        if (group.status !== 'OPEN') {
          throw new AppError(400, 'GROUP_CLOSED', 'Exclusions cannot be modified after the draw');
        }

        await tx.exclusion.deleteMany({
          where: { id: exclusionId, groupId },
        });

        if (group.drawFailureNotifiedAt !== null) {
          await tx.group.update({
            where: { id: groupId },
            data: { drawFailureNotifiedAt: null },
          });
        }
      });

      return reply.status(204).send();
    },
  );

  // Run Draw manually (organizer only)
  app.post<{ Params: { id: string } }>(
    '/api/groups/:id/draw',
    { preHandler: [requireAuth] },
    async (request) => {
      const body = TriggerDrawSchema.parse(request.body ?? undefined);
      return executeGroupDraw(request.params.id, {
        actorUserId: request.currentUser!.id,
        avoidMutualPairs: body?.avoidMutualPairs ?? true,
      });
    },
  );

  // Get ONLY the authenticated user's own assignment (strict Anonymity Guard!)
  app.get<{ Params: { id: string } }>(
    '/api/groups/:id/my-assignment',
    { preHandler: [requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const groupId = request.params.id;

      const myMember = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: {
          group: { select: { allowAnonymousDelivery: true } },
        },
      });
      if (!myMember) {
        throw new AppError(403, 'FORBIDDEN', 'You are not a member of this group');
      }

      const assignment = await prisma.assignment.findUnique({
        where: { giverMemberId: myMember.id },
        include: {
          receiverMember: {
            include: {
              user: { select: { displayName: true, avatarUrl: true } },
              wishlist: {
                include: {
                  items: { orderBy: { createdAt: 'desc' } },
                },
              },
            },
          },
        },
      });

      if (!assignment) {
        return { assignment: null };
      }

      const w = assignment.receiverMember.wishlist;
      const allowDelivery = myMember.group.allowAnonymousDelivery;

      return {
        assignment: {
          giftBought: assignment.giftBought,
          giftBoughtAt: assignment.giftBoughtAt?.toISOString() ?? null,
          giftReceived: assignment.giftReceived,
          deliveryStatus: assignment.deliveryStatus,
          deliveryCarrier: assignment.deliveryCarrier,
          trackingCode: assignment.trackingCode,
          deliveryNote: assignment.deliveryNote,
          receiver: {
            displayName: assignment.receiverMember.user.displayName,
            avatarUrl: assignment.receiverMember.user.avatarUrl,
            wishlist: w
              ? {
                  antiWishlist: w.antiWishlist,
                  sizes: w.sizes,
                  notes: w.notes,
                  needsDelivery: allowDelivery ? w.needsDelivery : false,
                  deliveryCity: allowDelivery ? w.deliveryCity : null,
                  deliveryProvider: allowDelivery ? w.deliveryProvider : null,
                  pickupPointAddress: allowDelivery ? w.pickupPointAddress : null,
                  pickupPointNote: allowDelivery ? w.pickupPointNote : null,
                  items: w.items.map((item) => ({
                    id: item.id,
                    title: item.title,
                    comment: item.comment,
                    url: item.url,
                    imageUrl: item.imageUrl,
                    price: item.price,
                    currency: item.currency,
                    marketplace: item.marketplace,
                    fitsBudget: item.fitsBudget,
                  })),
                }
              : null,
          },
        },
      };
    },
  );
}
