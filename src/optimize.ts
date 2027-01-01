import type { Pt, Run, View } from './types.ts';
import { dist } from './util.ts';

/* A step is one stop on the route: `run index * 2`, plus 1 when that run is walked backwards. */
const runOf = (t: number): number => t >> 1;
const flip = (t: number): number => t ^ 1;

/** Unlit cable lengths for one photo's runs. */
interface Legs {
  count: number;
  /** Where the route starts: the controller, or the first run's first point when none is marked. */
  start: Pt;
  entry: (t: number) => Pt;
  exit: (t: number) => Pt;
  /** From the controller to the first run; free when no controller is marked. */
  lead: (t: number) => number;
  /** From the end of one run to the beginning of the next. */
  hop: (a: number, b: number) => number;
}

function legsOf(runs: Run[], from: Pt | null): Legs {
  const ends = runs.flatMap((r) => [r.pts[0], r.pts.at(-1) as Pt]);
  const entry = (t: number): Pt => ends[t],
    exit = (t: number): Pt => ends[flip(t)];
  return {
    count: runs.length,
    start: from || ends[0],
    entry,
    exit,
    lead: (t) => (from ? dist(from, entry(t)) : 0),
    hop: (a, b) => dist(exit(a), entry(b)),
  };
}

/** The shortest route, by dynamic programming over (runs already lit, last step). */
function exactRoute({ count, lead, hop }: Legs): number[] {
  const width = count * 2,
    all = (1 << count) - 1,
    INF = 1e18;
  const cost = new Float64Array((all + 1) * width).fill(INF),
    from = new Int32Array((all + 1) * width).fill(-1);
  for (let t = 0; t < width; t++) cost[(1 << runOf(t)) * width + t] = lead(t);

  const extend = (lit: number, last: number): void => {
    const at = lit * width + last;
    for (let t = 0; t < width; t++) {
      const bit = 1 << runOf(t);
      if (lit & bit) continue;
      const to = (lit | bit) * width + t,
        c = cost[at] + hop(last, t);
      if (c < cost[to]) {
        cost[to] = c;
        from[to] = at;
      }
    }
  };
  for (let lit = 1; lit <= all; lit++)
    for (let t = 0; t < width; t++) if (lit & (1 << runOf(t))) extend(lit, t);

  let best = INF,
    id = -1;
  for (let i = all * width; i < cost.length; i++)
    if (cost[i] < best) {
      best = cost[i];
      id = i;
    }
  const route: number[] = [];
  for (; id >= 0; id = from[id]) route.unshift(id % width);
  return route;
}

/** Always walk to the nearest unlit run end next. */
function greedyRoute({ count, start, entry, exit }: Legs): number[] {
  const left = new Set(Array.from({ length: count * 2 }, (_, t) => t)),
    route: number[] = [];
  let at = start;
  while (route.length < count) {
    let pick = -1,
      near = Infinity;
    for (const t of left) {
      const d = dist(at, entry(t));
      if (d < near) {
        near = d;
        pick = t;
      }
    }
    route.push(pick);
    left.delete(pick);
    left.delete(flip(pick));
    at = exit(pick);
  }
  return route;
}

/** Every route one change away: a stretch reversed, one run flipped, or one run moved. */
function* neighbours(route: number[]): Generator<number[]> {
  const n = route.length;
  for (let a = 0; a < n - 1; a++)
    for (let b = a + 1; b < n; b++)
      yield [
        ...route.slice(0, a),
        ...route
          .slice(a, b + 1)
          .reverse()
          .map(flip),
        ...route.slice(b + 1),
      ];
  for (let k = 0; k < n; k++) yield route.map((t, j) => (j === k ? flip(t) : t));
  for (let k = 0; k < n; k++) {
    const rest = route.filter((_, j) => j !== k),
      forwards = runOf(route[k]) * 2;
    for (let at = 0; at < n; at++)
      for (const t of [forwards, flip(forwards)])
        yield [...rest.slice(0, at), t, ...rest.slice(at)];
  }
}

/** Take the first change that shortens the route, and repeat until none does or the time is up. */
function improveRoute(route: number[], { lead, hop }: Legs): number[] {
  const deadline = performance.now() + 400;
  const cost = (q: number[]): number =>
    q.reduce((sum, t, k) => sum + (k ? hop(q[k - 1], t) : lead(t)), 0);
  const shorter = (q: number[]): number[] | null => {
    const base = cost(q);
    for (const next of neighbours(q)) {
      if (performance.now() >= deadline) return null;
      if (cost(next) < base - 1e-6) return next;
    }
    return null;
  };
  for (let round = 0; round < 200; round++) {
    const next = shorter(route);
    if (!next) break;
    route = next;
  }
  return route;
}

/** Reorder and orient a photo's runs to minimise unlit jumper length (exact up to 12 runs, heuristic above). */
export function optimize(v: View): void {
  const runs = v.runs;
  if (runs.length < 1) return;
  const legs = legsOf(runs, v.start || null);
  const route = runs.length <= 12 ? exactRoute(legs) : improveRoute(greedyRoute(legs), legs);
  v.runs = route.map((t) => {
    const r = runs[runOf(t)];
    if (!r) throw new Error('optimize: route index out of range');
    r.rev = t % 2 === 1;
    return r;
  });
}
