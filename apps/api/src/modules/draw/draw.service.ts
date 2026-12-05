import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { tBackend } from '../../lib/i18n.js';
import { computeSecretSantaDraw } from './draw.algorithm.js';
import { notifyUser } from '../notifications/notifications.service.js';

export interface ExecuteGroupDrawOptions {
  actorUserId?: string;
  isScheduled?: boolean;
  avoidMutualPairs?: boolean;
}

export async function executeGroupDraw(
  groupId: string,
  options: ExecuteGroupDrawOptions = {},
) {
  const avoidMutualPairs = options.avoidMutualPairs ?? true;

  const result = await prisma.$transaction(async (tx) => {
    // Lock the Group row first so draw cannot race with join/leave/removeMember/updateGroup/exclusions
    await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;

    const group = await tx.group.findUnique({
      where: { id: groupId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, displayName: true, locale: true },
            },
          },
        },
        exclusions: true,
      },
    });

    if (!group) {
      throw new AppError(404, 'GROUP_NOT_FOUND', 'Group not found');
    }

    if (!options.isScheduled && group.organizerId !== options.actorUserId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the group organizer can run the draw');
    }

    if (group.status !== 'OPEN') {
      throw new AppError(400, 'DRAW_ALREADY_DONE', 'The draw has already been completed');
    }

    const memberIds = group.members.map((m) => m.id);
    const drawResult = computeSecretSantaDraw(
      memberIds,
      group.exclusions.map((e) => ({
        fromMemberId: e.fromMemberId,
        toMemberId: e.toMemberId,
      })),
      { avoidMutualPairs },
    );

    if (!drawResult.ok) {
      const blockedMember = drawResult.blockedMemberId
        ? group.members.find((m) => m.id === drawResult.blockedMemberId)
        : undefined;

      const detailedMessage = blockedMember
        ? `${drawResult.message} (${blockedMember.user.displayName})`
        : drawResult.message;

      throw new AppError(422, drawResult.code, detailedMessage);
    }

    await tx.assignment.createMany({
      data: drawResult.pairs.map((pair) => ({
        groupId: group.id,
        giverMemberId: pair.giverMemberId,
        receiverMemberId: pair.receiverMemberId,
      })),
    });

    await tx.group.update({
      where: { id: group.id },
      data: {
        status: 'DRAWN',
        drawFailureNotifiedAt: null,
      },
    });

    return {
      groupId: group.id,
      groupTitle: group.title,
      participants: group.members.map((m) => ({
        userId: m.userId,
        locale: m.user.locale,
      })),
      isSingleCycle: drawResult.isSingleCycle,
    };
  });

  // Notify every participant non-blocking after transaction commits (never leaks who got whom!)
  void Promise.allSettled(
    result.participants.map((participant) =>
      notifyUser(participant.userId, {
        type: 'DRAW_COMPLETED',
        title: tBackend(participant.locale, 'notif.drawCompleted.title', {
          groupTitle: result.groupTitle,
        }),
        body: tBackend(participant.locale, 'notif.drawCompleted.body'),
        linkUrl: `/groups/${result.groupId}`,
      }),
    ),
  );

  return {
    groupId: result.groupId,
    status: 'DRAWN' as const,
    isSingleCycle: result.isSingleCycle,
  };
}
