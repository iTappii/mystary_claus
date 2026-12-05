import { describe, expect, it } from 'vitest';
import {
  computeSecretSantaDraw,
  findMatchingBipartite,
  type DrawExclusion,
} from '../modules/draw/draw.algorithm.js';

function assertValidDraw(
  members: string[],
  exclusions: DrawExclusion[],
  pairs: Array<{ giverMemberId: string; receiverMemberId: string }>,
  expectNoMutualPairs = true,
) {
  expect(pairs).toHaveLength(members.length);
  const givers = new Set(pairs.map((p) => p.giverMemberId));
  const receivers = new Set(pairs.map((p) => p.receiverMemberId));
  expect(givers.size).toBe(members.length);
  expect(receivers.size).toBe(members.length);

  const forbidden = new Set(exclusions.map((e) => `${e.fromMemberId}->${e.toMemberId}`));
  const map = new Map(pairs.map((p) => [p.giverMemberId, p.receiverMemberId]));

  for (const m of members) {
    const r = map.get(m);
    expect(r).toBeDefined();
    expect(r).not.toBe(m);
    expect(forbidden.has(`${m}->${r}`)).toBe(false);
    if (expectNoMutualPairs) {
      expect(map.get(r!)).not.toBe(m);
    }
  }
}

describe('computeSecretSantaDraw', () => {
  it('rejects groups with fewer than 3 participants', () => {
    const res1 = computeSecretSantaDraw(['a'], []);
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.code).toBe('NOT_ENOUGH_MEMBERS');

    const res2 = computeSecretSantaDraw(['a', 'b'], []);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.code).toBe('NOT_ENOUGH_MEMBERS');
  });

  it('produces a valid single closed circle for 3, 4, 5, 6, and 50 participants', () => {
    for (const size of [3, 4, 5, 6, 50]) {
      const members = Array.from({ length: size }, (_, i) => `m${i + 1}`);
      const res = computeSecretSantaDraw(members, []);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.isSingleCycle).toBe(true);
        assertValidDraw(members, [], res.pairs, true);
      }
    }
  });

  it('respects mutual couple/family exclusions across 3 couples (6 members)', () => {
    const members = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
    const exclusions: DrawExclusion[] = [
      { fromMemberId: 'a1', toMemberId: 'a2' },
      { fromMemberId: 'a2', toMemberId: 'a1' },
      { fromMemberId: 'b1', toMemberId: 'b2' },
      { fromMemberId: 'b2', toMemberId: 'b1' },
      { fromMemberId: 'c1', toMemberId: 'c2' },
      { fromMemberId: 'c2', toMemberId: 'c1' },
    ];

    for (let run = 0; run < 100; run++) {
      const res = computeSecretSantaDraw(members, exclusions);
      expect(res.ok).toBe(true);
      if (res.ok) {
        assertValidDraw(members, exclusions, res.pairs, true);
      }
    }
  });

  it('falls back to valid 3+3 disjoint cycles when exclusions prevent a single Hamiltonian cycle', () => {
    const groupA = ['a1', 'a2', 'a3'];
    const groupB = ['b1', 'b2', 'b3'];
    const members = [...groupA, ...groupB];
    const exclusions: DrawExclusion[] = [];

    // Forbid all cross edges between groupA and groupB
    for (const a of groupA) {
      for (const b of groupB) {
        exclusions.push({ fromMemberId: a, toMemberId: b });
        exclusions.push({ fromMemberId: b, toMemberId: a });
      }
    }

    const res = computeSecretSantaDraw(members, exclusions);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.isSingleCycle).toBe(false);
      assertValidDraw(members, exclusions, res.pairs, true);
    }
  });

  it('returns IMPOSSIBLE_EXCLUSIONS when a member has no valid receiver', () => {
    const members = ['a', 'b', 'c'];
    const exclusions: DrawExclusion[] = [
      { fromMemberId: 'a', toMemberId: 'b' },
      { fromMemberId: 'a', toMemberId: 'c' },
    ];

    const res = computeSecretSantaDraw(members, exclusions);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('IMPOSSIBLE_EXCLUSIONS');
      expect(res.blockedMemberId).toBe('a');
    }
  });

  it('returns ONLY_MUTUAL_PAIRS_POSSIBLE when exclusions force a 2-cycle (A <-> B)', () => {
    // 4 members split into two isolated pairs {a,b} and {c,d}: only A<->B and C<->D is valid
    const members = ['a', 'b', 'c', 'd'];
    const exclusions: DrawExclusion[] = [
      { fromMemberId: 'a', toMemberId: 'c' },
      { fromMemberId: 'a', toMemberId: 'd' },
      { fromMemberId: 'b', toMemberId: 'c' },
      { fromMemberId: 'b', toMemberId: 'd' },
      { fromMemberId: 'c', toMemberId: 'a' },
      { fromMemberId: 'c', toMemberId: 'b' },
      { fromMemberId: 'd', toMemberId: 'a' },
      { fromMemberId: 'd', toMemberId: 'b' },
    ];

    const strictRes = computeSecretSantaDraw(members, exclusions, { avoidMutualPairs: true });
    expect(strictRes.ok).toBe(false);
    if (!strictRes.ok) {
      expect(strictRes.code).toBe('ONLY_MUTUAL_PAIRS_POSSIBLE');
    }
  });

  it('succeeds with avoidMutualPairs: false when only 2-cycles are possible', () => {
    const members = ['a', 'b', 'c', 'd'];
    const exclusions: DrawExclusion[] = [
      { fromMemberId: 'a', toMemberId: 'c' },
      { fromMemberId: 'a', toMemberId: 'd' },
      { fromMemberId: 'b', toMemberId: 'c' },
      { fromMemberId: 'b', toMemberId: 'd' },
      { fromMemberId: 'c', toMemberId: 'a' },
      { fromMemberId: 'c', toMemberId: 'b' },
      { fromMemberId: 'd', toMemberId: 'a' },
      { fromMemberId: 'd', toMemberId: 'b' },
    ];

    const relaxedRes = computeSecretSantaDraw(members, exclusions, { avoidMutualPairs: false });
    expect(relaxedRes.ok).toBe(true);
    if (relaxedRes.ok) {
      expect(relaxedRes.isSingleCycle).toBe(false);
      assertValidDraw(members, exclusions, relaxedRes.pairs, false);
      const map = new Map(relaxedRes.pairs.map((p) => [p.giverMemberId, p.receiverMemberId]));
      expect(map.get('a')).toBe('b');
      expect(map.get('b')).toBe('a');
      expect(map.get('c')).toBe('d');
      expect(map.get('d')).toBe('c');
    }
  });

  it('handles duplicate participant IDs and invalid / edge-case inputs safely', () => {
    // Empty input
    const emptyRes = computeSecretSantaDraw([], []);
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) expect(emptyRes.code).toBe('NOT_ENOUGH_MEMBERS');

    // Duplicates collapsing to fewer than 3 unique participants
    const dupTooFew = computeSecretSantaDraw(['a', 'a', 'b', 'b', 'a'], []);
    expect(dupTooFew.ok).toBe(false);
    if (!dupTooFew.ok) expect(dupTooFew.code).toBe('NOT_ENOUGH_MEMBERS');

    // Duplicates with >= 3 unique participants deduplicate cleanly
    const dupValid = computeSecretSantaDraw(['a', 'b', 'c', 'a', 'c'], [
      { fromMemberId: 'a', toMemberId: 'a' }, // self-exclusion ignored
      { fromMemberId: 'ghost', toMemberId: 'a' }, // unknown member ignored
    ]);
    expect(dupValid.ok).toBe(true);
    if (dupValid.ok) {
      assertValidDraw(['a', 'b', 'c'], [], dupValid.pairs, true);
    }

    // Member with zero possible incoming givers
    const blockedIncoming = computeSecretSantaDraw(
      ['a', 'b', 'c'],
      [
        { fromMemberId: 'a', toMemberId: 'c' },
        { fromMemberId: 'b', toMemberId: 'c' },
      ],
    );
    expect(blockedIncoming.ok).toBe(false);
    if (!blockedIncoming.ok) {
      expect(blockedIncoming.code).toBe('IMPOSSIBLE_EXCLUSIONS');
      expect(blockedIncoming.blockedMemberId).toBe('c');
    }
  });

  it('solves large graphs (72 participants) with dense exclusions via bipartite matching & draw fast (<1s)', () => {
    // 12 disjoint clusters of 6 (72 participants) with intra-cluster couple exclusions:
    // ~94% of all directed edges are forbidden, no single Hamiltonian cycle exists.
    const clusters: string[][] = Array.from({ length: 12 }, (_, c) =>
      Array.from({ length: 6 }, (_, i) => `c${c}_m${i}`),
    );
    const members = clusters.flat();
    const exclusions: DrawExclusion[] = [];

    for (let ci = 0; ci < clusters.length; ci++) {
      const cluster = clusters[ci];
      // Forbid all cross-cluster edges
      for (let cj = 0; cj < clusters.length; cj++) {
        if (ci === cj) continue;
        for (const from of cluster) {
          for (const to of clusters[cj]) {
            exclusions.push({ fromMemberId: from, toMemberId: to });
          }
        }
      }
      // Also forbid 3 mutual couples inside each cluster
      for (let pairIdx = 0; pairIdx < 6; pairIdx += 2) {
        exclusions.push({ fromMemberId: cluster[pairIdx], toMemberId: cluster[pairIdx + 1] });
        exclusions.push({ fromMemberId: cluster[pairIdx + 1], toMemberId: cluster[pairIdx] });
      }
    }

    // Build adjacency map for direct findMatchingBipartite test
    const forbidden = new Set(exclusions.map((e) => `${e.fromMemberId}->${e.toMemberId}`));
    const allowed = new Map<string, string[]>();
    for (const giver of members) {
      allowed.set(
        giver,
        members.filter((receiver) => receiver !== giver && !forbidden.has(`${giver}->${receiver}`)),
      );
    }

    const startBipartite = performance.now();
    const bipartitePairs = findMatchingBipartite(members, allowed);
    const bipartiteElapsedMs = performance.now() - startBipartite;

    expect(bipartitePairs).not.toBeNull();
    expect(bipartiteElapsedMs).toBeLessThan(1000);
    if (bipartitePairs) {
      assertValidDraw(members, exclusions, bipartitePairs, false);
    }

    // Verify findMatchingBipartite returns null when extraForbidden breaks Hall's condition
    const extraForbidden = new Set<string>(
      (allowed.get('c0_m0') ?? []).map((target) => `c0_m0->${target}`),
    );
    expect(findMatchingBipartite(members, allowed, undefined, extraForbidden)).toBeNull();

    // Full computeSecretSantaDraw on the 72-participant dense-exclusion graph
    const startDraw = performance.now();
    const drawRes = computeSecretSantaDraw(members, exclusions, { avoidMutualPairs: true });
    const drawElapsedMs = performance.now() - startDraw;

    expect(drawRes.ok).toBe(true);
    expect(drawElapsedMs).toBeLessThan(1000);
    if (drawRes.ok) {
      expect(drawRes.isSingleCycle).toBe(false);
      assertValidDraw(members, exclusions, drawRes.pairs, true);
    }
  });

  it('passes 1000 randomized stress runs with exclusions (SSOT invariant)', () => {
    const members = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8'];
    const exclusions: DrawExclusion[] = [
      { fromMemberId: 'u1', toMemberId: 'u2' },
      { fromMemberId: 'u2', toMemberId: 'u1' },
      { fromMemberId: 'u3', toMemberId: 'u4' },
      { fromMemberId: 'u5', toMemberId: 'u6' },
      { fromMemberId: 'u6', toMemberId: 'u5' },
    ];

    for (let i = 0; i < 1000; i++) {
      const res = computeSecretSantaDraw(members, exclusions);
      expect(res.ok).toBe(true);
      if (res.ok) {
        assertValidDraw(members, exclusions, res.pairs, true);
      }
    }
  });
});
