import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lpf, oriented, plen, pointAt, pxPerFt } from '../../src/geometry.ts';
import type { Pt, Run, View } from '../../src/types.ts';
import { dist, esc, fmt } from '../../src/util.ts';

const ptArb: fc.Arbitrary<Pt> = fc.tuple(
  fc.double({ min: -1e4, max: 1e4, noNaN: true }),
  fc.double({ min: -1e4, max: 1e4, noNaN: true }),
);

describe('geometry', () => {
  it('computes polyline length across segments', () => {
    expect(plen([])).toBe(0);
    expect(plen([[10, 20]])).toBe(0);
    expect(
      plen([
        [0, 0],
        [3, 4],
        [3, 14],
      ]),
    ).toBeCloseTo(15, 10);
  });

  it('plen is non-negative and invariant under reversal (property)', () => {
    fc.assert(
      fc.property(fc.array(ptArb, { minLength: 2, maxLength: 20 }), (pts) => {
        const fwd = plen(pts);
        const rev = plen(pts.slice().reverse());
        expect(fwd).toBeGreaterThanOrEqual(0);
        expect(fwd).toBeCloseTo(rev, 6);
        expect(fwd).toBeGreaterThanOrEqual(dist(pts[0], pts.at(-1) as Pt) - 1e-6);
      }),
    );
  });

  it('oriented reverses without mutating run points', () => {
    const run: Run = {
      id: 'r1',
      name: 'Roof',
      kind: 'roof',
      pts: [
        [0, 0],
        [10, 0],
        [20, 5],
      ],
      rev: true,
      ovr: null,
    };
    const pts = oriented(run);
    expect(pts).toEqual([
      [20, 5],
      [10, 0],
      [0, 0],
    ]);
    expect(run.pts[0]).toEqual([0, 0]);
    run.rev = false;
    expect(oriented(run)).toEqual(run.pts);
  });

  it('pxPerFt computes scale or returns null when invalid', () => {
    const base: View = {
      id: 'v1',
      name: 'Front',
      w: 1000,
      h: 800,
      newCtrl: true,
      cal: { a: [100, 200], b: [300, 200], ft: 10 },
      start: null,
      runs: [],
    };
    expect(pxPerFt(base)).toBeCloseTo(20, 10);
    expect(pxPerFt({ ...base, cal: null })).toBeNull();
    expect(pxPerFt({ ...base, cal: { a: [10, 10], b: [10, 10], ft: 10 } })).toBeNull();
    expect(pxPerFt({ ...base, cal: { a: [0, 0], b: [10, 0], ft: 0 } })).toBeNull();
  });

  it('lpf converts density units and clamps spacing', () => {
    expect(lpf({ unit: 'per_ft', dens: 12 })).toBe(12);
    expect(lpf({ unit: 'per_m', dens: 60 })).toBeCloseTo(60 / 3.28084, 6);
    expect(lpf({ unit: 'spacing_in', dens: 4 })).toBe(3);
    expect(lpf({ unit: 'spacing_in', dens: 0 })).toBe(120);
  });

  it('pointAt interpolates along a polyline and clamps past the end', () => {
    const pts: Pt[] = [
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    expect(pointAt(pts, 0)).toEqual([0, 0]);
    expect(pointAt(pts, 5)).toEqual([5, 0]);
    expect(pointAt(pts, 15)).toEqual([10, 5]);
    expect(pointAt(pts, 100)).toEqual([10, 10]);
  });
});

describe('util', () => {
  it('esc escapes all HTML special characters', () => {
    expect(esc(`<img src="x" onerror='alert(1)&'>`)).toBe(
      '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&amp;&#39;&gt;',
    );
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
  });

  it('fmt formats finite numbers and returns dash for null/NaN', () => {
    expect(fmt(null)).toBe('–');
    expect(fmt(undefined)).toBe('–');
    expect(fmt(Number.NaN)).toBe('–');
    const options = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
    expect(fmt(12.345, 1)).toBe((12.3).toLocaleString(undefined, options));
    expect(fmt(12.36, 1)).toBe((12.4).toLocaleString(undefined, options));
  });
});
