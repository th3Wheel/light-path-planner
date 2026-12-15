import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { oriented } from '../../src/geometry.ts';
import { optimize } from '../../src/optimize.ts';
import type { Pt, Run, View } from '../../src/types.ts';
import { dist } from '../../src/util.ts';

function makeRun(id: string, a: Pt, b: Pt): Run {
  return { id, name: id, kind: 'roof', pts: [a, b], rev: false, ovr: null };
}

function makeView(runs: Run[], start: Pt | null = null): View {
  return {
    id: 'v1',
    name: 'Front',
    w: 1400,
    h: 900,
    newCtrl: true,
    cal: null,
    start,
    runs,
  };
}

function routeCost(runs: Run[], start: Pt | null): number {
  if (!runs.length) return 0;
  let total = 0;
  let prev = start;
  for (const r of runs) {
    const pts = oriented(r);
    if (prev) total += dist(prev, pts[0]);
    prev = pts.at(-1) as Pt;
  }
  return total;
}

function bruteForceMinCost(runs: Run[], start: Pt | null): number {
  const n = runs.length;
  let best = Infinity;
  const used = new Array<boolean>(n).fill(false);
  const dfs = (depth: number, prev: Pt | null, cost: number) => {
    if (cost >= best) return;
    if (depth === n) {
      best = cost;
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      const a = runs[i].pts[0];
      const b = runs[i].pts.at(-1) as Pt;
      dfs(depth + 1, b, cost + (prev ? dist(prev, a) : 0));
      dfs(depth + 1, a, cost + (prev ? dist(prev, b) : 0));
      used[i] = false;
    }
  };
  dfs(0, start, 0);
  return best;
}

describe('optimize', () => {
  it('handles empty and single-run views', () => {
    const empty = makeView([]);
    optimize(empty);
    expect(empty.runs).toEqual([]);

    const single = makeView([makeRun('r1', [100, 0], [10, 0])], [0, 0]);
    optimize(single);
    expect(single.runs.map((r) => r.id)).toEqual(['r1']);
    expect(single.runs[0].rev).toBe(true);
  });

  it('finds the exact global minimum for <= 12 runs (property)', () => {
    const segArb = fc.tuple(
      fc.integer({ min: 0, max: 500 }),
      fc.integer({ min: 0, max: 500 }),
      fc.integer({ min: 0, max: 500 }),
      fc.integer({ min: 0, max: 500 }),
    );
    fc.assert(
      fc.property(
        fc.array(segArb, { minLength: 2, maxLength: 5 }),
        fc.option(fc.tuple(fc.integer({ min: 0, max: 500 }), fc.integer({ min: 0, max: 500 })), {
          nil: null,
        }),
        (segs, start) => {
          const runs = segs.map(([x1, y1, x2, y2], i) => makeRun(`r${i}`, [x1, y1], [x2, y2]));
          const expectedMin = bruteForceMinCost(runs, start);
          const v = makeView(
            runs.map((r) => ({ ...r })),
            start,
          );
          optimize(v);
          expect(new Set(v.runs.map((r) => r.id))).toEqual(new Set(runs.map((r) => r.id)));
          expect(v.runs.length).toBe(runs.length);
          expect(routeCost(v.runs, start)).toBeCloseTo(expectedMin, 6);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('uses heuristic for > 12 runs and improves a scrambled chain', () => {
    // 16 runs laid out left-to-right, supplied in scrambled order and reversed
    const ordered = Array.from({ length: 16 }, (_, i) =>
      makeRun(`r${i}`, [i * 50 + 40, 100], [i * 50, 100]),
    );
    const scrambled = [
      ...ordered.filter((_, i) => i % 2 === 1),
      ...ordered.filter((_, i) => i % 2 === 0),
    ];
    const before = routeCost(scrambled, [0, 100]);
    const v = makeView(scrambled, [0, 100]);
    optimize(v);
    const after = routeCost(v.runs, [0, 100]);
    expect(new Set(v.runs.map((r) => r.id))).toEqual(new Set(ordered.map((r) => r.id)));
    expect(after).toBeLessThan(before);
  });

  it('[LPP-REG-006] completes quickly on huge run counts without freezing', () => {
    const runs = Array.from({ length: 100 }, (_, i) =>
      makeRun(`r${i}`, [(i * 37) % 1000, (i * 73) % 800], [(i * 53) % 1000, (i * 97) % 800]),
    );
    const v = makeView(runs, [0, 0]);
    const t0 = performance.now();
    optimize(v);
    const elapsed = performance.now() - t0;
    expect(v.runs.length).toBe(100);
    expect(new Set(v.runs.map((r) => r.id)).size).toBe(100);
    expect(elapsed).toBeLessThan(2000);
  });
});
