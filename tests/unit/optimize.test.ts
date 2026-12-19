import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { oriented } from '../../src/geometry.ts';
import { optimize } from '../../src/optimize.ts';
import type { Pt, Run } from '../../src/types.ts';
import { dist } from '../../src/util.ts';
import { assertProperty, run, view } from './helpers.ts';

const cost = (runs: Run[], start: Pt | null): number => {
  let c = 0;
  let at = start;
  for (const r of runs) {
    const pts = oriented(r);
    if (at) c += dist(at, pts[0]);
    at = pts.at(-1) as Pt;
  }
  return c;
};

/** Independent oracle: try every order and every orientation. */
const brute = (runs: Run[], start: Pt | null): number => {
  let best = Infinity;
  const go = (left: Run[], chosen: Run[]) => {
    if (!left.length) {
      best = Math.min(best, cost(chosen, start));
      return;
    }
    left.forEach((r, i) => {
      for (const rev of [false, true]) {
        go(
          left.filter((_, j) => j !== i),
          [...chosen, { ...r, rev }],
        );
      }
    });
  };
  go(runs, []);
  return best;
};

const seg = (name: string, a: Pt, b: Pt) => run(name, [a, b]);

describe('optimize', () => {
  it('LPP-T-OPT-001 orders and flips runs along a line (hand-worked: total jumper 10)', () => {
    const v = view('v', [seg('B', [30, 0], [20, 0]), seg('A', [0, 0], [10, 0])], { start: [0, 0] });
    optimize(v);
    expect(v.runs.map((r) => [r.name, r.rev])).toEqual([
      ['A', false],
      ['B', true],
    ]);
    expect(cost(v.runs, [0, 0])).toBe(10);
  });

  it('LPP-T-OPT-002 an empty photo is left alone', () => {
    const v = view('v', []);
    optimize(v);
    expect(v.runs).toEqual([]);
  });

  it('LPP-T-OPT-003 a single run is oriented to start nearest the entry point', () => {
    const v = view('v', [seg('A', [0, 0], [100, 0])], { start: [90, 0] });
    optimize(v);
    expect(v.runs[0]?.rev).toBe(true);
  });

  it('LPP-T-OPT-004 the result is the true minimum for up to 6 runs (brute-force oracle)', async () => {
    const pt = fc.tuple(fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 50 }));
    await assertProperty(
      fc.property(
        fc.array(fc.tuple(pt, pt), { minLength: 1, maxLength: 6 }),
        fc.option(pt, { nil: null }),
        (ends, start) => {
          const runs = ends.map(([a, b], i) => seg(`r${i}`, a, b));
          const v = view(
            'v',
            runs.map((r) => ({ ...r })),
            { start },
          );
          optimize(v);
          expect(cost(v.runs, start)).toBeCloseTo(brute(runs, start), 6);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('LPP-T-OPT-005 above 12 runs every run is kept exactly once and the route is no worse than the input order', () => {
    const runs = Array.from({ length: 14 }, (_, i) =>
      seg(`r${i}`, [(i * 37) % 90, (i * 53) % 90], [(i * 11) % 90, (i * 71) % 90]),
    );
    const v = view(
      'v',
      runs.map((r) => ({ ...r })),
      { start: [0, 0] },
    );
    const before = cost(runs, [0, 0]);
    optimize(v);
    expect(v.runs.map((r) => r.name).sort()).toEqual(runs.map((r) => r.name).sort());
    expect(cost(v.runs, [0, 0])).toBeLessThanOrEqual(before);
  });
});
