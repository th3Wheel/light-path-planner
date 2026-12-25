import type { Pt, View } from './types.ts';
import { dist } from './util.ts';

type Step = [index: number, orientation: 0 | 1];

/** Reorder and orient a photo's runs to minimise unlit jumper length (exact up to 12 runs, heuristic above). */
export function optimize(v: View): void {
  const R = v.runs,
    n = R.length;
  if (n < 1) return;
  const E = R.map((r) => [r.pts[0], r.pts.at(-1) as Pt] as const),
    S = v.start || null;
  const ent = (i: number, o: number): Pt => E[i]?.[o as 0 | 1],
    ex = (i: number, o: number): Pt => E[i]?.[(1 - o) as 0 | 1];
  let seq: Step[];
  if (n <= 12) {
    const M = 1 << n,
      INF = 1e18,
      dp = new Float64Array(M * n * 2).fill(INF),
      par = new Int32Array(M * n * 2).fill(-1);
    for (let i = 0; i < n; i++)
      for (let o = 0; o < 2; o++) dp[((1 << i) * n + i) * 2 + o] = S ? dist(S, ent(i, o)) : 0;
    for (let m = 1; m < M; m++)
      for (let i = 0; i < n; i++) {
        if (!((m >> i) & 1)) continue;
        for (let o = 0; o < 2; o++) {
          const cst = dp[(m * n + i) * 2 + o];
          if (cst >= INF) continue;
          const e = ex(i, o);
          for (let j = 0; j < n; j++) {
            if ((m >> j) & 1) continue;
            const nm = m | (1 << j);
            for (let p = 0; p < 2; p++) {
              const nc = cst + dist(e, ent(j, p)),
                id = (nm * n + j) * 2 + p;
              if (nc < dp[id]) {
                dp[id] = nc;
                par[id] = (m * n + i) * 2 + o;
              }
            }
          }
        }
      }
    let best = INF,
      bi = -1;
    for (let i = 0; i < n; i++)
      for (let o = 0; o < 2; o++) {
        const id = ((M - 1) * n + i) * 2 + o;
        if (dp[id] < best) {
          best = dp[id];
          bi = id;
        }
      }
    seq = [];
    let id = bi;
    while (id >= 0) {
      const o = id % 2,
        i = ((id - o) / 2) % n;
      seq.unshift([i, o as 0 | 1]);
      id = par[id];
    }
  } else {
    const left = new Set(R.map((_, i) => i));
    seq = [];
    let at: Pt = S || E[0]?.[0];
    while (left.size) {
      let b: Step | null = null,
        bd = Infinity;
      for (const i of left)
        for (let o = 0; o < 2; o++) {
          const d = dist(at, ent(i, o));
          if (d < bd) {
            bd = d;
            b = [i, o as 0 | 1];
          }
        }
      const pick = b as Step;
      seq.push(pick);
      left.delete(pick[0]);
      at = ex(pick[0], pick[1]);
    }
    const cost = (q: Step[]): number => {
      let c = S ? dist(S, ent(...q[0])) : 0;
      for (let k = 1; k < q.length; k++) c += dist(ex(...q[k - 1]), ent(...q[k]));
      return c;
    };
    const flip = ([i, o]: Step): Step => [i, (1 - o) as 0 | 1];
    let improved = true,
      guard = 0;
    const deadline = performance.now() + 400;
    while (improved && guard++ < 200 && performance.now() < deadline) {
      improved = false;
      const base = cost(seq);
      for (let a = 0; a < n - 1 && !improved && performance.now() < deadline; a++)
        for (let b = a + 1; b < n; b++) {
          const t = seq.slice(0, a).concat(
            seq
              .slice(a, b + 1)
              .reverse()
              .map(flip),
            seq.slice(b + 1),
          );
          if (cost(t) < base - 1e-6) {
            seq = t;
            improved = true;
            break;
          }
        }
      for (let k = 0; k < n && !improved; k++) {
        const t = seq.map((x, j) => (j === k ? flip(x) : x));
        if (cost(t) < base - 1e-6) {
          seq = t;
          improved = true;
        }
      }
      for (let k = 0; k < n && !improved && performance.now() < deadline; k++) {
        const rest = seq.slice(0, k).concat(seq.slice(k + 1));
        for (let at = 0; at <= rest.length && !improved; at++)
          for (let o = 0; o < 2; o++) {
            const t = rest.slice(0, at).concat([[seq[k][0], o as 0 | 1]], rest.slice(at));
            if (cost(t) < base - 1e-6) {
              seq = t;
              improved = true;
              break;
            }
          }
      }
    }
  }
  v.runs = seq.map(([i, o]) => {
    const r = R[i];
    if (!r) throw new Error('optimize: route index out of range');
    r.rev = o === 1;
    return r;
  });
}
