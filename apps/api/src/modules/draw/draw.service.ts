import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { computeSecretSantaDraw } from './draw.algorithm.js';
import { notifyUser } from '../notifications/notifications.service.js';

export async function executeGroupDraw(
  groupId: string,
  options: { actorUserId?: string; isScheduled?: boolean } = {},
) {
  const result = await prisma.$transaction(async (tx) => {
    const group = await tx.group.findUnique({
      where: { id: groupId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, displayName: true },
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
      { avoidMutualPairs: true },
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
      data: { status: 'DRAWN' },
    });

    return {
      groupId: group.id,
      groupTitle: group.title,
      participantUserIds: group.members.map((m) => m.userId),
      isSingleCycle: drawResult.isSingleCycle,
    };
  });

  // Notify every participant asynchronously (never leaks who got whom!)
  await Promise.allSettled(
    result.participantUserIds.map((userId) =>
      notifyUser(userId, {
        type: 'DRAW_COMPLETED',
        title: `Жеребьёвка в «${result.groupTitle}» прошла!`,
        body: 'Зайди в Mystery Claus, чтобы узнать своего получателя и посмотреть его вишлист.',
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
