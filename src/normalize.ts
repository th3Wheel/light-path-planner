import { isKind } from './config.ts';
import { normSettings } from './settings.ts';
import type { Calibration, Project, Pt, Run, View } from './types.ts';
import { dist, toText, uid } from './util.ts';

/* Every project from storage, the account or an imported file is rebuilt from typed values before use. */

export const okId = (x: unknown): x is string =>
  typeof x === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x);

/** Clamp a value to [lo, hi]; `d` when it is not a finite number. */
export const num = <D extends number | null = null>(
  x: unknown,
  lo: number,
  hi: number,
  d: D = null as D,
): number | D => {
  const n = +(x as number);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export const normPt = (a: unknown): Pt | null =>
  Array.isArray(a) &&
  a.length >= 2 &&
  Number.isFinite(+(a[0] as number)) &&
  Number.isFinite(+(a[1] as number))
    ? [num(a[0], -1e5, 1e5, 0), num(a[1], -1e5, 1e5, 0)]
    : null;

type Loose = Record<string, unknown>;
const isObj = (x: unknown): x is Loose => !!x && typeof x === 'object';

function normRun(r: unknown): Run | null {
  if (!isObj(r) || !Array.isArray(r.pts)) return null;
  const pts = (r.pts as unknown[])
    .slice(0, 200)
    .map(normPt)
    .filter((p): p is Pt => !!p);
  if (pts.length < 2) return null;
  return {
    id: okId(r.id) ? r.id : uid(),
    name: toText(r.name ?? 'Run').slice(0, 60),
    kind: isKind(r.kind) ? r.kind : 'other',
    pts,
    rev: !!r.rev,
    ovr: num(r.ovr, 0, 10000) || null,
  };
}

export function normView(v: unknown): View | null {
  if (!isObj(v)) return null;
  const cal = isObj(v.cal) ? v.cal : undefined;
  const a = normPt(cal?.a),
    b = normPt(cal?.b),
    cf = num(cal?.ft, 0.1, 10000);
  const calibration: Calibration | null = a && b && cf && dist(a, b) >= 1 ? { a, b, ft: cf } : null;
  return {
    id: okId(v.id) ? v.id : uid(),
    name: toText(v.name ?? 'Photo').slice(0, 40),
    w: num(v.w, 1, 20000, 1000),
    h: num(v.h, 1, 20000, 750),
    sample: !!v.sample,
    asset: okId(v.asset) ? v.asset : undefined,
    newCtrl: !!v.newCtrl,
    linkFt: num(v.linkFt, 0, 5000) || null,
    cal: calibration,
    start: normPt(v.start),
    runs: (Array.isArray(v.runs) ? (v.runs as unknown[]) : [])
      .slice(0, 300)
      .map(normRun)
      .filter((r): r is Run => !!r),
  };
}

export function normProject(p: unknown): Project | null {
  if (!isObj(p) || !Array.isArray(p.views)) return null;
  const views = (p.views as unknown[])
    .slice(0, 40)
    .map(normView)
    .filter((v): v is View => !!v);
  if (views[0]) views[0].newCtrl = true;
  return {
    v: 1,
    id: okId(p.id) ? p.id : uid(),
    name: toText(p.name ?? 'House plan').slice(0, 60),
    updated: num(p.updated, 0, 1e14, 0),
    sample: !!p.sample,
    settings: normSettings(p.settings),
    views,
  };
}
