import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

/** 13 scattered runs, one more than the exact search handles. */
const scattered = (seed: number): Run[] =>
  Array.from({ length: 13 }, (_, i) =>
    seg(
      `r${i}`,
      [(i * 37 * seed) % 91, (i * 53 + seed) % 97],
      [(i * 11 + seed) % 89, (i * 71 * seed) % 83],
    ),
  );

describe('optimize', () => {
  // optimize() stops improving after 400 ms. With the clock stopped, a slow machine cannot change the result.
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(0);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it('LPP-T-OPT-006 above 12 runs no single flip or reversed stretch would shorten the route', () => {
    for (const start of [[0, 0] as Pt, null])
      for (let seed = 1; seed <= 300; seed++) {
        const v = view('v', scattered(seed), { start });
        optimize(v);
        let shortest = Infinity;
        for (let a = 0; a < 13; a++)
          for (let b = a; b < 13; b++) {
            const turned = v.runs
              .slice(a, b + 1)
              .reverse()
              .map((r) => ({ ...r, rev: !r.rev }));
            const other = [...v.runs.slice(0, a), ...turned, ...v.runs.slice(b + 1)];
            shortest = Math.min(shortest, cost(other, start));
          }
        expect(shortest).toBeGreaterThanOrEqual(cost(v.runs, start) - 1e-6);
      }
  });

  it('LPP-T-OPT-007 above 12 runs moving any one run elsewhere would not shorten the route', () => {
    for (const start of [[0, 0] as Pt, null])
      for (let seed = 1; seed <= 300; seed++) {
        const v = view('v', scattered(seed), { start });
        optimize(v);
        let shortest = Infinity;
        v.runs.forEach((moved, from) => {
          const rest = v.runs.filter((_, i) => i !== from);
          for (let to = 0; to <= rest.length; to++)
            for (const rev of [false, true]) {
              const other = [...rest.slice(0, to), { ...moved, rev }, ...rest.slice(to)];
              shortest = Math.min(shortest, cost(other, start));
            }
        });
        expect(shortest).toBeGreaterThanOrEqual(cost(v.runs, start) - 1e-6);
      }
  });

  describe('when the time is up at once', () => {
    beforeEach(() => {
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000));
    });

    /** `count` runs on a line, 4 long and 2 apart, going right from x = 2, listed far end first; then one at x = -3. */
    const line = (count: number): Run[] => [
      ...Array.from({ length: count }, (_, i) => {
        const x = 2 + 6 * (count - 1 - i);
        return seg(`right${count - i}`, [x + 4, 0], [x, 0]);
      }),
      seg('left', [-3, 0], [-4, 0]),
    ];
    const rights = (count: number) => Array.from({ length: count }, (_, i) => `right${i + 1}`);

    it('LPP-T-OPT-008 13 runs keep the nearest-first route from the controller (hand-worked: total jumper 99)', () => {
      const v = view('v', line(12), { start: [0, 0] });
      optimize(v);
      expect(v.runs.map((r) => r.name)).toEqual([...rights(12), 'left']);
      expect(cost(v.runs, [0, 0])).toBe(99);
    });

    it('LPP-T-OPT-009 with no controller, 13 runs start at the first point of the first run', () => {
      const v = view('v', line(12), { start: null });
      optimize(v);
      expect(v.runs.map((r) => r.name)).toEqual([...rights(12).reverse(), 'left']);
      expect(v.runs.every((r) => !r.rev)).toBe(true);
    });

    it('LPP-T-OPT-010 12 runs still get the shortest route (hand-worked: total jumper 29)', () => {
      const v = view('v', line(11), { start: [0, 0] });
      optimize(v);
      expect(v.runs.map((r) => r.name)).toEqual(['left', ...rights(11)]);
      expect(cost(v.runs, [0, 0])).toBe(29);
    });
  });
});
