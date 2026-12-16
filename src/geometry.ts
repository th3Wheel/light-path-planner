import type { Pt, Run, Settings, View } from './types.ts';
import { dist } from './util.ts';

export const plen = (pts: Pt[]): number => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
};

export const oriented = (r: Run): Pt[] => (r.rev ? r.pts.slice().reverse() : r.pts);

export const pxPerFt = (v: View): number | null =>
  v.cal && v.cal.ft > 0 && dist(v.cal.a, v.cal.b) > 0 ? dist(v.cal.a, v.cal.b) / v.cal.ft : null;

/** LEDs per foot for the density setting. */
export const lpf = (s: Pick<Settings, 'unit' | 'dens'>): number =>
  s.unit === 'per_m' ? s.dens / 3.28084 : s.unit === 'per_ft' ? s.dens : 12 / Math.max(0.1, s.dens);

/** The point `d` units along a polyline (the last point when `d` is past the end). */
export function pointAt(pts: Pt[], d: number): Pt {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    const L = dist(a, b);
    if (d <= L && L > 0) {
      const t = d / L;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    d -= L;
  }
  return pts.at(-1) as Pt;
}
