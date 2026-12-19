import { describe, expect, it } from 'vitest';
import { lpf, oriented, plen, pointAt, pxPerFt } from '../../src/geometry.ts';
import type { Pt } from '../../src/types.ts';
import { run, view } from './helpers.ts';

describe('geometry', () => {
  it('LPP-T-GEO-001 plen sums segment lengths', () => {
    const pts: Pt[] = [
      [0, 0],
      [3, 4],
      [3, 10],
    ];
    expect(plen(pts)).toBe(11);
    expect(plen([[5, 5]])).toBe(0);
    expect(plen([])).toBe(0);
  });

  it('LPP-T-GEO-002 oriented reverses a reversed run without changing the original', () => {
    const r = run(
      'a',
      [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
      { rev: true },
    );
    expect(oriented(r)).toEqual([
      [2, 0],
      [1, 0],
      [0, 0],
    ]);
    expect(r.pts[0]).toEqual([0, 0]);
    expect(oriented({ ...r, rev: false })).toEqual(r.pts);
  });

  it('LPP-T-GEO-003 pxPerFt is pixels per foot, or null without a usable scale', () => {
    expect(pxPerFt(view('v', []))).toBe(10);
    expect(pxPerFt(view('v', [], { cal: null }))).toBeNull();
    expect(pxPerFt(view('v', [], { cal: { a: [0, 0], b: [0, 0], ft: 5 } }))).toBeNull();
    expect(pxPerFt(view('v', [], { cal: { a: [0, 0], b: [10, 0], ft: 0 } }))).toBeNull();
  });

  it('LPP-T-GEO-004 lpf converts each density unit to LEDs per foot', () => {
    expect(lpf({ unit: 'per_ft', dens: 12 })).toBe(12);
    expect(lpf({ unit: 'per_m', dens: 36 })).toBeCloseTo(36 / 3.28084, 6);
    expect(lpf({ unit: 'spacing_in', dens: 3 })).toBe(4);
  });

  it('LPP-T-GEO-005 lpf never divides by a spacing below 0.1 inch', () => {
    expect(lpf({ unit: 'spacing_in', dens: 0 })).toBe(120);
  });

  it('LPP-T-GEO-006 pointAt walks along the polyline and stops at the end', () => {
    const pts: Pt[] = [
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    expect(pointAt(pts, 5)).toEqual([5, 0]);
    expect(pointAt(pts, 15)).toEqual([10, 5]);
    expect(pointAt(pts, 999)).toEqual([10, 10]);
  });

  it('LPP-T-GEO-007 pointAt skips zero-length segments', () => {
    const pts: Pt[] = [
      [0, 0],
      [0, 0],
      [4, 0],
    ];
    expect(pointAt(pts, 2)).toEqual([2, 0]);
  });
});
