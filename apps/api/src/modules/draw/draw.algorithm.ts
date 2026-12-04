export interface DrawExclusion {
  fromMemberId: string;
  toMemberId: string;
}

export interface DrawPair {
  giverMemberId: string;
  receiverMemberId: string;
}

export type DrawErrorCode =
  | 'NOT_ENOUGH_MEMBERS'
  | 'IMPOSSIBLE_EXCLUSIONS'
  | 'ONLY_MUTUAL_PAIRS_POSSIBLE';

export type DrawResult =
  | {
      ok: true;
      pairs: DrawPair[];
      isSingleCycle: boolean;
    }
  | {
      ok: false;
      code: DrawErrorCode;
      message: string;
      blockedMemberId?: string;
    };

export interface DrawOptions {
  avoidMutualPairs?: boolean;
  rng?: () => number;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Pure server-side Secret Santa draw algorithm.
 * Guarantees:
 *  - Bijection: every member gives to exactly 1 and receives from exactly 1
 *  - No self-gifting: f(u) !== u
 *  - All organizer exclusions respected
 *  - When avoidMutualPairs is true (default), prefers a single closed cycle ("по кругу")
 *    and otherwise guarantees no 2-cycles (f(f(u)) !== u).
 */
export function computeSecretSantaDraw(
  rawMemberIds: string[],
  exclusions: DrawExclusion[],
  options: DrawOptions = {},
): DrawResult {
  const avoidMutualPairs = options.avoidMutualPairs ?? true;
  const rng = options.rng ?? Math.random;

  const memberIds = Array.from(new Set(rawMemberIds));
  const n = memberIds.length;

  if (n < 3) {
    return {
      ok: false,
      code: 'NOT_ENOUGH_MEMBERS',
      message: 'Для жеребьёвки нужно минимум 3 участника',
    };
  }

  const forbidden = new Set<string>();
  for (const ex of exclusions) {
    forbidden.add(`${ex.fromMemberId}->${ex.toMemberId}`);
  }

  // Build allowed directed adjacency sets
  const allowed = new Map<string, string[]>();
  const inDegree = new Map<string, number>(memberIds.map((id) => [id, 0]));

  for (const giver of memberIds) {
    const targets: string[] = [];
    for (const receiver of memberIds) {
      if (giver === receiver) continue;
      if (forbidden.has(`${giver}->${receiver}`)) continue;
      targets.push(receiver);
      inDegree.set(receiver, (inDegree.get(receiver) ?? 0) + 1);
    }
    allowed.set(giver, targets);
  }

  // Fast necessary-condition check
  for (const id of memberIds) {
    if ((allowed.get(id)?.length ?? 0) === 0) {
      return {
        ok: false,
        code: 'IMPOSSIBLE_EXCLUSIONS',
        message: 'Жеребьёвка невозможна: у одного из участников не осталось допустимых получателей из-за исключений',
        blockedMemberId: id,
      };
    }
    if ((inDegree.get(id) ?? 0) === 0) {
      return {
        ok: false,
        code: 'IMPOSSIBLE_EXCLUSIONS',
        message: 'Жеребьёвка невозможна: одному из участников никто не может подарить подарок из-за исключений',
        blockedMemberId: id,
      };
    }
  }

  // Stage 1: Try to find a randomized Hamiltonian cycle (one closed circle)
  const cyclePairs = findHamiltonianCycle(memberIds, allowed, rng);
  if (cyclePairs) {
    verifyPairsOrThrow(memberIds, forbidden, cyclePairs, true);
    return { ok: true, pairs: cyclePairs, isSingleCycle: true };
  }

  // Stage 2: Fallback to randomized MRV backtracking without 2-cycles
  if (avoidMutualPairs) {
    const noMutualPairs = findMatchingMRV(memberIds, allowed, true, rng);
    if (noMutualPairs) {
      verifyPairsOrThrow(memberIds, forbidden, noMutualPairs, true);
      return { ok: true, pairs: noMutualPairs, isSingleCycle: false };
    }

    // Check whether a matching exists if 2-cycles were allowed (for clearer error message)
    const withMutualPairs = findMatchingMRV(memberIds, allowed, false, rng);
    if (withMutualPairs) {
      return {
        ok: false,
        code: 'ONLY_MUTUAL_PAIRS_POSSIBLE',
        message:
          'С текущими исключениями невозможно провести жеребьёвку без взаимных пар (когда двое дарят друг другу). Уберите часть исключений или добавьте участников.',
      };
    }

    return {
      ok: false,
      code: 'IMPOSSIBLE_EXCLUSIONS',
      message:
        'Жеребьёвка невозможна с текущими исключениями. Пожалуйста, ослабьте ограничения.',
    };
  }

  // When mutual pairs are explicitly permitted
  const anyMatching = findMatchingMRV(memberIds, allowed, false, rng);
  if (anyMatching) {
    verifyPairsOrThrow(memberIds, forbidden, anyMatching, false);
    return { ok: true, pairs: anyMatching, isSingleCycle: false };
  }

  return {
    ok: false,
    code: 'IMPOSSIBLE_EXCLUSIONS',
    message:
      'Жеребьёвка невозможна с текущими исключениями. Пожалуйста, ослабьте ограничения.',
  };
}

function findHamiltonianCycle(
  memberIds: string[],
  allowed: Map<string, string[]>,
  rng: () => number,
): DrawPair[] | null {
  const n = memberIds.length;
  // Pick a random start node (or lowest-degree node with tie-breaking)
  const shuffledNodes = shuffle(memberIds, rng);
  const start = shuffledNodes[0];

  const allowedSet = new Map<string, Set<string>>();
  for (const [k, list] of allowed.entries()) {
    allowedSet.set(k, new Set(list));
  }

  const visited = new Set<string>([start]);
  const path: string[] = [start];
  let steps = 0;
  const maxSteps = Math.max(10_000, n * n * 40);

  function dfs(current: string): boolean {
    if (++steps > maxSteps) return false;

    if (path.length === n) {
      return allowedSet.get(current)?.has(start) ?? false;
    }

    // Shuffle candidates, then order by Warnsdorff heuristic (fewest onward unvisited moves)
    const candidates = shuffle(
      (allowed.get(current) ?? []).filter((next) => !visited.has(next)),
      rng,
    );

    if (candidates.length === 0) return false;

    candidates.sort((a, b) => {
      const degA = (allowed.get(a) ?? []).filter((x) => !visited.has(x) && x !== a).length;
      const degB = (allowed.get(b) ?? []).filter((x) => !visited.has(x) && x !== b).length;
      return degA - degB;
    });

    for (const next of candidates) {
      visited.add(next);
      path.push(next);
      if (dfs(next)) return true;
      path.pop();
      visited.delete(next);
    }

    return false;
  }

  if (!dfs(start)) return null;

  const pairs: DrawPair[] = [];
  for (let i = 0; i < n; i++) {
    pairs.push({
      giverMemberId: path[i],
      receiverMemberId: path[(i + 1) % n],
    });
  }
  return pairs;
}

function findMatchingMRV(
  memberIds: string[],
  allowed: Map<string, string[]>,
  forbidMutualPairs: boolean,
  rng: () => number,
): DrawPair[] | null {
  const n = memberIds.length;
  const assigned = new Map<string, string>(); // giver -> receiver
  const usedReceivers = new Set<string>();
  let steps = 0;
  const maxSteps = Math.max(25_000, n * n * 60);

  function backtrack(): boolean {
    if (++steps > maxSteps) return false;
    if (assigned.size === n) return true;

    // Pick unassigned giver with Minimum Remaining Values (MRV)
    let bestGiver: string | null = null;
    let bestCandidates: string[] | null = null;

    for (const giver of memberIds) {
      if (assigned.has(giver)) continue;
      const candidates = (allowed.get(giver) ?? []).filter((receiver) => {
        if (usedReceivers.has(receiver)) return false;
        if (forbidMutualPairs && assigned.get(receiver) === giver) return false;
        return true;
      });

      if (candidates.length === 0) return false;

      if (!bestCandidates || candidates.length < bestCandidates.length) {
        bestGiver = giver;
        bestCandidates = candidates;
        if (candidates.length === 1) break;
      }
    }

    if (!bestGiver || !bestCandidates) return false;

    const randomized = shuffle(bestCandidates, rng);
    for (const receiver of randomized) {
      assigned.set(bestGiver, receiver);
      usedReceivers.add(receiver);

      if (backtrack()) return true;

      assigned.delete(bestGiver);
      usedReceivers.delete(receiver);
    }

    return false;
  }

  if (!backtrack()) return null;

  return memberIds.map((giver) => ({
    giverMemberId: giver,
    receiverMemberId: assigned.get(giver)!,
  }));
}

function verifyPairsOrThrow(
  memberIds: string[],
  forbidden: Set<string>,
  pairs: DrawPair[],
  forbidMutualPairs: boolean,
): void {
  if (pairs.length !== memberIds.length) {
    throw new Error('Draw invariant failed: pair count mismatch');
  }
  const givers = new Set<string>();
  const receivers = new Set<string>();
  const map = new Map<string, string>();

  for (const p of pairs) {
    if (p.giverMemberId === p.receiverMemberId) {
      throw new Error('Draw invariant failed: self-assignment');
    }
    if (forbidden.has(`${p.giverMemberId}->${p.receiverMemberId}`)) {
      throw new Error('Draw invariant failed: exclusion violated');
    }
    givers.add(p.giverMemberId);
    receivers.add(p.receiverMemberId);
    map.set(p.giverMemberId, p.receiverMemberId);
  }

  if (givers.size !== memberIds.length || receivers.size !== memberIds.length) {
    throw new Error('Draw invariant failed: not a bijection');
  }

  if (forbidMutualPairs) {
    for (const [g, r] of map.entries()) {
      if (map.get(r) === g) {
        throw new Error('Draw invariant failed: mutual pair detected');
      }
    }
  }
}
