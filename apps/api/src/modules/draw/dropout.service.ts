import type { Prisma } from '@prisma/client';
import { AppError } from '../../lib/errors.js';

export interface DropoutHealResult {
  reassignedGiverUserIds: string[];
  strategy: 'DIRECT_BRIDGE' | 'SIMILAR_WISHLIST_SWAP' | 'CYCLE_SPLICE' | 'NONE';
}

interface WishlistLike {
  notes: string | null;
  sizes: string | null;
  items: Array<{ title: string; comment: string | null }>;
}

/**
 * Extracts normalized keyword tokens (Latin, Cyrillic, Kazakh) from a wishlist
 * so we can match a dropped member's wishlist to the most similar remaining member.
 */
export function extractWishlistTokens(wishlist: WishlistLike | null | undefined): Set<string> {
  const tokens = new Set<string>();
  if (!wishlist) return tokens;

  const chunks: string[] = [];
  if (wishlist.notes) chunks.push(wishlist.notes);
  if (wishlist.sizes) chunks.push(wishlist.sizes);
  for (const item of wishlist.items) {
    if (item.title) chunks.push(item.title);
    if (item.comment) chunks.push(item.comment);
  }

  const text = chunks.join(' ').toLowerCase();
  const matches = text.match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  for (const word of matches) {
    tokens.add(word);
  }
  return tokens;
}

export function computeWishlistSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.has(token)) shared++;
  }
  if (shared === 0) return 0;
  const union = a.size + b.size - shared;
  return shared / union;
}

/**
 * Safely removes a member during DRAWN status and heals the Secret Santa graph
 * so NOBODY is left without a gift:
 * 1. First tries to match the orphaned giver (A) to a remaining member (M) with
 *    the most similar wishlist to the dropped member (X) — swapping M's unbought
 *    Santa (S_M) onto the orphaned receiver (B).
 * 2. If X's wishlist is empty/not ready or no better swap exists, bridges A -> B directly
 *    (giving A straight to the person who was left without a Santa).
 */
export async function removeMemberAndHealDraw(
  tx: Prisma.TransactionClient,
  groupId: string,
  droppedMemberId: string,
): Promise<DropoutHealResult> {
  const [members, assignments, exclusions] = await Promise.all([
    tx.groupMember.findMany({
      where: { groupId },
      include: {
        wishlist: {
          include: {
            items: { select: { title: true, comment: true } },
          },
        },
      },
    }),
    tx.assignment.findMany({
      where: { groupId },
    }),
    tx.exclusion.findMany({
      where: { groupId },
    }),
  ]);

  const memberById = new Map(members.map((m) => [m.id, m]));
  const droppedMember = memberById.get(droppedMemberId);
  const incomingToDropped = assignments.find((a) => a.receiverMemberId === droppedMemberId);
  const outgoingFromDropped = assignments.find((a) => a.giverMemberId === droppedMemberId);

  const excludedSet = new Set(exclusions.map((e) => `${e.fromMemberId}->${e.toMemberId}`));
  const isAllowed = (fromId: string, toId: string) =>
    fromId !== toId && !excludedSet.has(`${fromId}->${toId}`);

  if (members.length <= 2) {
    throw new AppError(
      400,
      'MIN_MEMBERS_REQUIRED',
      'At least 2 members must remain in an active Secret Santa game',
    );
  }

  // Remove the dropped member (cascades their broken incoming/outgoing assignments)
  await tx.groupMember.delete({ where: { id: droppedMemberId } });

  if (!incomingToDropped || !outgoingFromDropped) {
    return { reassignedGiverUserIds: [], strategy: 'NONE' };
  }

  const giverA = incomingToDropped.giverMemberId;
  const receiverB = outgoingFromDropped.receiverMemberId;
  const giverAUserId = memberById.get(giverA)?.userId;

  const resetDetectiveGuessesFor = async (memberIds: string[]) => {
    if (memberIds.length === 0) return;
    await tx.santaGuess.deleteMany({
      where: {
        groupId,
        guesserMemberId: { in: memberIds },
      },
    });
  };

  // Edge case: A and X were a 2-cycle (A -> X -> A). Splice A into another active cycle.
  if (giverA === receiverB) {
    const eligibleOthers = assignments.filter(
      (a) =>
        a.giverMemberId !== droppedMemberId &&
        a.receiverMemberId !== droppedMemberId &&
        a.giverMemberId !== giverA &&
        a.receiverMemberId !== giverA,
    );
    const otherAssignment =
      eligibleOthers.find(
        (a) =>
          !a.giftBought &&
          isAllowed(a.giverMemberId, giverA) &&
          isAllowed(giverA, a.receiverMemberId),
      ) ??
      eligibleOthers.find((a) => !a.giftBought) ??
      eligibleOthers.find(
        (a) => isAllowed(a.giverMemberId, giverA) && isAllowed(giverA, a.receiverMemberId),
      ) ??
      eligibleOthers[0];

    if (otherAssignment) {
      await tx.assignment.delete({ where: { id: otherAssignment.id } });
      await tx.assignment.create({
        data: {
          groupId,
          giverMemberId: otherAssignment.giverMemberId,
          receiverMemberId: giverA,
        },
      });
      await tx.assignment.create({
        data: {
          groupId,
          giverMemberId: giverA,
          receiverMemberId: otherAssignment.receiverMemberId,
        },
      });
      await resetDetectiveGuessesFor([giverA, otherAssignment.receiverMemberId]);

      const notifyIds = [
        giverAUserId,
        memberById.get(otherAssignment.giverMemberId)?.userId,
      ].filter((id): id is string => Boolean(id));

      return { reassignedGiverUserIds: notifyIds, strategy: 'CYCLE_SPLICE' };
    }

    return { reassignedGiverUserIds: [], strategy: 'NONE' };
  }

  // Try matching A to a remaining receiver M with the MOST SIMILAR wishlist to X
  // (or any exclusion-safe swap if direct bridge A -> B violates an exclusion)
  const droppedTokens = extractWishlistTokens(droppedMember?.wishlist);
  const receiverBTokens = extractWishlistTokens(memberById.get(receiverB)?.wishlist);
  const directSimilarity = computeWishlistSimilarity(droppedTokens, receiverBTokens);
  const directAllowed = isAllowed(giverA, receiverB);

  if (droppedTokens.size > 0 || !directAllowed) {
    let bestCandidate: {
      assignment: (typeof assignments)[number];
      score: number;
    } | null = null;

    for (const candidateAssignment of assignments) {
      const sM = candidateAssignment.giverMemberId;
      const mId = candidateAssignment.receiverMemberId;

      if (
        sM === droppedMemberId ||
        mId === droppedMemberId ||
        mId === giverA ||
        mId === receiverB ||
        sM === receiverB
      ) {
        continue;
      }

      // Never disrupt a Santa who already bought their gift (unless direct bridge is forbidden)
      if (directAllowed && (candidateAssignment.giftBought || candidateAssignment.giftReceived)) {
        continue;
      }

      if (!isAllowed(giverA, mId) || !isAllowed(sM, receiverB)) {
        continue;
      }

      const mTokens = extractWishlistTokens(memberById.get(mId)?.wishlist);
      const score = computeWishlistSimilarity(droppedTokens, mTokens);

      const qualifies = !directAllowed ? true : score > directSimilarity && score > 0;
      if (qualifies && (!bestCandidate || score > bestCandidate.score)) {
        bestCandidate = { assignment: candidateAssignment, score };
      }
    }

    if (bestCandidate) {
      const sM = bestCandidate.assignment.giverMemberId;
      const mId = bestCandidate.assignment.receiverMemberId;

      await tx.assignment.delete({ where: { id: bestCandidate.assignment.id } });
      await tx.assignment.create({
        data: {
          groupId,
          giverMemberId: giverA,
          receiverMemberId: mId,
          giftBought: incomingToDropped.giftBought,
          giftBoughtAt: incomingToDropped.giftBoughtAt,
        },
      });
      await tx.assignment.create({
        data: {
          groupId,
          giverMemberId: sM,
          receiverMemberId: receiverB,
        },
      });
      await resetDetectiveGuessesFor([mId, receiverB]);

      const notifyIds = [giverAUserId, memberById.get(sM)?.userId].filter((id): id is string =>
        Boolean(id),
      );

      return { reassignedGiverUserIds: notifyIds, strategy: 'SIMILAR_WISHLIST_SWAP' };
    }
  }

  // Fallback (wishlist empty/not ready or no better swap): bridge A directly to B (orphaned receiver)
  await tx.assignment.create({
    data: {
      groupId,
      giverMemberId: giverA,
      receiverMemberId: receiverB,
      giftBought: false,
      giftBoughtAt: null,
    },
  });
  await resetDetectiveGuessesFor([receiverB]);

  return {
    reassignedGiverUserIds: giverAUserId ? [giverAUserId] : [],
    strategy: 'DIRECT_BRIDGE',
  };
}
