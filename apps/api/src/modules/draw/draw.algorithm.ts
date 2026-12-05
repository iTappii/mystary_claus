import crypto from 'node:crypto';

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

function shuffle<T>(items: T[], rng?: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng ? Math.floor(rng() * (i + 1)) : crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function checkIsSingleCycle(pairs: DrawPair[]): boolean {
  if (pairs.length === 0) return false;
  const map = new Map<string, string>();
  for (const p of pairs) {
    map.set(p.giverMemberId, p.receiverMemberId);
  }
  const start = pairs[0].giverMemberId;
  let curr: string | undefined = start;
  let count = 0;
  while (curr !== undefined && count < pairs.length) {
    curr = map.get(curr);
    count++;
    if (curr === start) {
      return count === pairs.length;
    }
  }
  return false;
}

/**
 * Pure server-side Secret Santa draw algorithm.
 * Guarantees:
 *  - Bijection: every member gives to exactly 1 and receives from exactly 1
 *  - No self-gifting: f(u) !== u
 *  - All organizer exclusions respected
 *  - Cryptographically secure shuffling via crypto.randomInt (unless custom rng provided)
 *  - Polynomial-time Hopcroft-Karp bipartite matching fallback so valid solutions
 *    are never missed if MRV backtracking hits its step cap
 *  - When avoidMutualPairs is true (default), prefers a single closed cycle ("по кругу")
 *    and otherwise guarantees no 2-cycles (f(f(u)) !== u).
 */
export function computeSecretSantaDraw(
  rawMemberIds: string[],
  exclusions: DrawExclusion[],
  options: DrawOptions = {},
): DrawResult {
  const avoidMutualPairs = options.avoidMutualPairs ?? true;
  const rng = options.rng;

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
  const allowedSet = new Map<string, Set<string>>();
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
    allowedSet.set(giver, new Set(targets));
  }

  // Fast necessary-condition check
  for (const id of memberIds) {
    if ((allowed.get(id)?.length ?? 0) === 0) {
      return {
        ok: false,
        code: 'IMPOSSIBLE_EXCLUSIONS',
        message:
          'Жеребьёвка невозможна: у одного из участников не осталось допустимых получателей из-за исключений',
        blockedMemberId: id,
      };
    }
    if ((inDegree.get(id) ?? 0) === 0) {
      return {
        ok: false,
        code: 'IMPOSSIBLE_EXCLUSIONS',
        message:
          'Жеребьёвка невозможна: одному из участников никто не может подарить подарок из-за исключений',
        blockedMemberId: id,
      };
    }
  }

  // Stage 1: Try to find a randomized Hamiltonian cycle (one closed circle)
  const cyclePairs = findHamiltonianCycle(memberIds, allowed, allowedSet, rng);
  if (cyclePairs) {
    verifyPairsOrThrow(memberIds, forbidden, cyclePairs, true);
    return { ok: true, pairs: cyclePairs, isSingleCycle: true };
  }

  // Stage 2: When avoiding mutual pairs (default)
  if (avoidMutualPairs) {
    const noMutualPairs = findMatchingMRV(memberIds, allowed, true, rng);
    if (noMutualPairs) {
      verifyPairsOrThrow(memberIds, forbidden, noMutualPairs, true);
      return {
        ok: true,
        pairs: noMutualPairs,
        isSingleCycle: checkIsSingleCycle(noMutualPairs),
      };
    }

    // Stage 3: Polynomial-time Hopcroft-Karp bipartite matching fallback.
    // Exact check for whether ANY bijection exists, plus 2-cycle elimination so large/dense
    // graphs that hit MRV's step cap still find a valid non-mutual draw.
    const firstBipartite = findMatchingBipartite(memberIds, allowed, rng);
    if (!firstBipartite) {
      return {
        ok: false,
        code: 'IMPOSSIBLE_EXCLUSIONS',
        message:
          'Жеребьёвка невозможна с текущими исключениями. Пожалуйста, ослабьте ограничения.',
      };
    }

    let candidate: DrawPair[] | null = firstBipartite;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt > 0) {
        candidate = findMatchingBipartite(memberIds, allowed, rng);
      }
      if (!candidate) break;

      const resolved = eliminateMutualPairs(candidate, memberIds, allowed, allowedSet, rng);
      if (resolved) {
        verifyPairsOrThrow(memberIds, forbidden, resolved, true);
        return {
          ok: true,
          pairs: resolved,
          isSingleCycle: checkIsSingleCycle(resolved),
        };
      }
    }

    return {
      ok: false,
      code: 'ONLY_MUTUAL_PAIRS_POSSIBLE',
      message:
        'С текущими исключениями невозможно провести жеребьёвку без взаимных пар (когда двое дарят друг другу). Уберите часть исключений или добавьте участников.',
    };
  }

  // When mutual pairs are explicitly permitted
  const anyMatching =
    findMatchingMRV(memberIds, allowed, false, rng) ??
    findMatchingBipartite(memberIds, allowed, rng);

  if (anyMatching) {
    verifyPairsOrThrow(memberIds, forbidden, anyMatching, false);
    return {
      ok: true,
      pairs: anyMatching,
      isSingleCycle: checkIsSingleCycle(anyMatching),
    };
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
  allowedSet: Map<string, Set<string>>,
  rng?: () => number,
): DrawPair[] | null {
  const n = memberIds.length;
  const shuffledNodes = shuffle(memberIds, rng);
  const start = shuffledNodes[0];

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
  rng?: () => number,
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

/**
 * Polynomial-time Hopcroft-Karp bipartite perfect matching (O(E * sqrt(V))).
 * Left side: givers [0..n-1], Right side: receivers [0..n-1].
 * Randomized adjacency ordering preserves unbiased draws.
 */
export function findMatchingBipartite(
  memberIds: string[],
  allowed: Map<string, string[]>,
  rng?: () => number,
  extraForbidden?: Set<string>,
): DrawPair[] | null {
  const n = memberIds.length;
  const indexOf = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    indexOf.set(memberIds[i], i);
  }

  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let u = 0; u < n; u++) {
    const giver = memberIds[u];
    const neighbors = shuffle(allowed.get(giver) ?? [], rng);
    for (const receiver of neighbors) {
      if (extraForbidden?.has(`${giver}->${receiver}`)) continue;
      const v = indexOf.get(receiver);
      if (v !== undefined) {
        adj[u].push(v);
      }
    }
    if (adj[u].length === 0) return null;
  }

  const INF = 0x3fffffff;
  const pairU = new Int32Array(n).fill(-1);
  const pairV = new Int32Array(n).fill(-1);
  const dist = new Int32Array(n);
  const queue = new Int32Array(n);
  let distNil = INF;

  function bfs(): boolean {
    let head = 0;
    let tail = 0;
    distNil = INF;

    for (let u = 0; u < n; u++) {
      if (pairU[u] === -1) {
        dist[u] = 0;
        queue[tail++] = u;
      } else {
        dist[u] = INF;
      }
    }

    while (head < tail) {
      const u = queue[head++];
      if (dist[u] >= distNil) continue;
      const neighbors = adj[u];
      for (let i = 0; i < neighbors.length; i++) {
        const v = neighbors[i];
        const nextU = pairV[v];
        if (nextU === -1) {
          distNil = dist[u] + 1;
        } else if (dist[nextU] === INF) {
          dist[nextU] = dist[u] + 1;
          queue[tail++] = nextU;
        }
      }
    }

    return distNil !== INF;
  }

  function dfs(u: number): boolean {
    const neighbors = adj[u];
    for (let i = 0; i < neighbors.length; i++) {
      const v = neighbors[i];
      const nextU = pairV[v];
      if (nextU === -1) {
        if (distNil === dist[u] + 1) {
          pairV[v] = u;
          pairU[u] = v;
          return true;
        }
      } else if (dist[nextU] === dist[u] + 1 && dfs(nextU)) {
        pairV[v] = u;
        pairU[u] = v;
        return true;
      }
    }
    dist[u] = INF;
    return false;
  }

  let matched = 0;
  const leftOrder = shuffle(
    Array.from({ length: n }, (_, i) => i),
    rng,
  );

  while (bfs()) {
    for (const u of leftOrder) {
      if (pairU[u] === -1 && dfs(u)) {
        matched++;
      }
    }
  }

  if (matched !== n) return null;

  return memberIds.map((giver, u) => ({
    giverMemberId: giver,
    receiverMemberId: memberIds[pairU[u]],
  }));
}

/**
 * Eliminates 2-cycles (u <-> v) from a valid perfect matching using:
 *  1) O(N) 2-opt cycle merges (strictly decreases 2-cycle count, never creates new 2-cycles)
 *  2) Targeted edge-forbidding Hopcroft-Karp re-matching when a 2-cycle cannot be merged directly.
 */
function eliminateMutualPairs(
  initialPairs: DrawPair[],
  memberIds: string[],
  allowed: Map<string, string[]>,
  allowedSet: Map<string, Set<string>>,
  rng?: () => number,
): DrawPair[] | null {
  let next = new Map<string, string>();
  for (const p of initialPairs) {
    next.set(p.giverMemberId, p.receiverMemberId);
  }

  const extraForbidden = new Set<string>();
  const maxReMatches = Math.min(memberIds.length, 16);

  for (let round = 0; round <= maxReMatches; round++) {
    // Phase 1: Greedily break all 2-cycles via 2-opt cycle merges
    let progress = true;
    while (progress) {
      progress = false;
      const mutuals = findMutualPairs(next);
      if (mutuals.length === 0) {
        return memberIds.map((giver) => ({
          giverMemberId: giver,
          receiverMemberId: next.get(giver)!,
        }));
      }

      const shuffledMembers = shuffle(memberIds, rng);
      for (const [u, v] of mutuals) {
        if (next.get(u) !== v || next.get(v) !== u) continue;

        let merged = false;
        for (const x of shuffledMembers) {
          if (x === u || x === v) continue;
          const y = next.get(x)!;
          if (allowedSet.get(u)?.has(y) && allowedSet.get(x)?.has(v)) {
            next.set(u, y);
            next.set(x, v);
            merged = true;
            progress = true;
            break;
          }
          if (allowedSet.get(v)?.has(y) && allowedSet.get(x)?.has(u)) {
            next.set(v, y);
            next.set(x, u);
            merged = true;
            progress = true;
            break;
          }
        }
        if (merged) break;
      }
    }

    const remaining = findMutualPairs(next);
    if (remaining.length === 0) {
      return memberIds.map((giver) => ({
        giverMemberId: giver,
        receiverMemberId: next.get(giver)!,
      }));
    }

    if (round === maxReMatches) break;

    // Phase 2: Try forbidding one direction of a stubborn 2-cycle and re-matching
    const [u, v] = remaining[0];
    const flip = rng ? rng() < 0.5 : crypto.randomInt(0, 2) === 0;
    const tryEdges = flip ? [`${v}->${u}`, `${u}->${v}`] : [`${u}->${v}`, `${v}->${u}`];

    let rematched: DrawPair[] | null = null;
    for (const edge of tryEdges) {
      extraForbidden.add(edge);
      rematched = findMatchingBipartite(memberIds, allowed, rng, extraForbidden);
      if (rematched) break;
      extraForbidden.delete(edge);
    }

    if (!rematched) {
      return null;
    }

    next = new Map<string, string>();
    for (const p of rematched) {
      next.set(p.giverMemberId, p.receiverMemberId);
    }
  }

  return null;
}

function findMutualPairs(next: Map<string, string>): Array<[string, string]> {
  const seen = new Set<string>();
  const result: Array<[string, string]> = [];
  for (const [u, v] of next.entries()) {
    if (seen.has(u)) continue;
    if (next.get(v) === u) {
      seen.add(u);
      seen.add(v);
      result.push([u, v]);
    }
  }
  return result;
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
