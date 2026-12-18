import { describe, expect, it } from 'vitest';
import { lpf, oriented, plen, pointAt, pxPerFt } from '../../src/geometry.ts';
import type { Pt } from '../../src/types.ts';
import { dist, esc, fmt } from '../../src/util.ts';
import { run, view } from './helpers.ts';

describe('util', () => {
  it('LPP-T-UTIL-001 esc replaces the five HTML metacharacters', () => {
    expect(esc(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('LPP-T-UTIL-002 esc leaves no angle bracket or quote in hostile text', () => {
    const out = esc('"><img src=x onerror=alert(1)><script>alert(2)</script>');
    expect(out).not.toMatch(/[<>"']/);
  });

  it('LPP-T-UTIL-003 esc turns null, undefined and numbers into text', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
    expect(esc(0)).toBe('0');
    expect(esc(12.5)).toBe('12.5');
  });

  it('LPP-T-UTIL-004 fmt shows a dash for missing or non-finite numbers', () => {
    for (const x of [null, undefined, NaN, Infinity, -Infinity]) expect(fmt(x)).toBe('–');
  });

  it('LPP-T-UTIL-005 fmt rounds to the requested decimals', () => {
    expect(fmt(3)).toBe('3');
    expect(fmt(12.345, 2)).toMatch(/^12[.,]35$|^12[.,]34$/);
    expect(fmt(2, 1)).toMatch(/^2[.,]0$/);
  });

  it('LPP-T-UTIL-006 dist is the Euclidean distance', () => {
    expect(dist([0, 0], [3, 4])).toBe(5);
    expect(dist([1, 1], [1, 1])).toBe(0);
  });
});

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
