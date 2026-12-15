import { BOARDS, MAX_PER_OUT, MIN_OUT_MA, PSU } from './config.ts';
import { lpf, oriented, plen, pointAt, pxPerFt } from './geometry.ts';
import { ledMemory } from './ledMemory.ts';
import type {
  Computed,
  Controller,
  Output,
  PixelController,
  Project,
  Pt,
  RunRow,
  Settings,
  ViewCalc,
} from './types.ts';
import { dist } from './util.ts';

/** True for a controller computed in smart-pixel mode. */
export const isPixel = (c: Controller): c is PixelController => 'ampsMax' in c;

/** WLED segment JSON for one controller; `s` is the project's settings. */
export const segJson = (c: Controller, s: Settings): string => {
  const seg: { id: number; start?: number; stop: number; n?: string }[] = c.segs.map((g, j) => ({
    id: j,
    start: g.start,
    stop: g.stop,
    n: g.n,
  }));
  const lim = Math.min(s.maxSeg, (BOARDS[s.board] || BOARDS.esp32).seg);
  for (let k = seg.length; k < lim; k++) seg.push({ id: k, stop: 0 });
  return JSON.stringify({ on: true, seg });
};

/** Lengths, LED numbering, outputs, power and WLED limits for the whole project. */
export function compute(p: Project): Computed {
  const s = p.settings,
    px = s.mode === 'pixel',
    per = lpf(s),
    out: Computed = { views: {}, ctrls: [] };
  let c: Controller | null = null;
  const jumpWarn = (ft: number | null): boolean => px && ft != null && ft > s.jumpMax;
  p.views.forEach((v, i) => {
    const k = pxPerFt(v),
      VV: ViewCalc = { runs: [], jumps: [], feeds: [], k };
    out.views[v.id] = VV;
    if (!c || v.newCtrl || i === 0) {
      c = {
        name: v.name,
        views: [v.name],
        ctrlView: v.id,
        ctrlPt: v.start || null,
        leds: 0,
        lit: 0,
        cum: 0,
        next: s.inject,
        strands: 0,
        chain: 0,
        feeds: 0,
        segs: [],
        outs: [],
        capped: 0,
        marks: 0,
        jump: 0,
        unknown: 0,
        unknownJumps: 0,
        unknownLinks: 0,
        flagged: 0,
        nulls: 0,
        skips: 0,
        idx: 0,
        bigRuns: [],
      };
      out.ctrls.push(c);
    } else c.views.push(v.name);
    const cc: Controller = c;
    let linkPending = cc.views.length > 1 && v.runs.length > 0;
    let prev: Pt | null = v.start || null;
    const bumpNull = () => {
      const last = cc.outs.at(-1);
      if (!last) return;
      cc.flagged++;
      if (s.nullPx) {
        cc.idx += 1;
        cc.nulls++;
        last.len += 1;
      }
    };
    for (const r of v.runs) {
      const pts = oriented(r),
        pxl = plen(pts),
        ft0 = r.ovr != null && r.ovr > 0 ? r.ovr : k && pxl > 0 ? pxl / k : null,
        ft = ft0 == null ? null : Math.min(ft0, 10000);
      if (ft0 != null && ft0 > 10000) cc.capped++;
      const leds = px && ft != null ? Math.max(1, Math.round(ft * per)) : null;
      const o = cc.outs.at(-1);
      const newOut = leds != null && (!o || (o.len > 0 && o.len + leds > s.ledsPerPin));
      const isFirstOut = newOut && !o;
      let nextO: Output | null = null;
      if (newOut) {
        nextO = {
          start: cc.idx,
          leds: 0,
          len: 0,
          skip: 0,
          dataFt: null,
          dataKnown: false,
          why: '',
          first: isFirstOut,
        };
        cc.outs.push(nextO);
        if (leds > s.ledsPerPin) cc.bigRuns.push(r.name);
      }
      const first = pts[0];
      if (newOut && !isFirstOut) {
        /* a new output gets its own data line from the controller; the cable from the previous photo is not used */
        if (nextO) {
          if (v.id !== cc.ctrlView) nextO.why = 'other';
          else if (!cc.ctrlPt) nextO.why = 'noctrl';
          else if (!k) nextO.why = 'noscale';
          else {
            const d = dist(cc.ctrlPt, first) / k;
            nextO.dataFt = d;
            nextO.dataKnown = true;
            cc.jump += d;
            const w = jumpWarn(d);
            VV.jumps.push({ a: cc.ctrlPt, b: first, ft: d, warn: w, out: true });
            if (w) {
              if (s.nullPx) {
                nextO.skip = 1;
                cc.skips++;
              } else cc.flagged++;
            }
          }
        }
        linkPending = false;
      } else {
        /* one physical cable: the link from the previous photo plus the jump from this photo's entry point */
        let jft: number | null = null,
          known = true;
        if (prev) {
          jft = k ? dist(prev, first) / k : null;
          if (jft == null) {
            known = false;
            cc.unknownJumps++;
          } else cc.jump += jft;
        }
        let total = jft;
        if (linkPending) {
          linkPending = false;
          if (v.linkFt != null && v.linkFt > 0) {
            cc.jump += v.linkFt;
            total = (total || 0) + v.linkFt;
          } else {
            cc.unknownLinks++;
            known = false;
          }
        }
        const w = known && jumpWarn(total);
        if (prev) VV.jumps.push({ a: prev, b: first, ft: jft, warn: w });
        if (w) {
          if (isFirstOut && nextO) {
            if (s.nullPx) {
              nextO.skip = 1;
              cc.skips++;
            } else cc.flagged++;
          } else bumpNull();
        }
      }
      if (nextO) nextO.start = cc.idx;
      prev = pts.at(-1) as Pt;
      if (ft == null) {
        cc.unknown++;
        VV.runs.push({ r, ft: null });
        continue;
      }
      const f = pxl > 0 ? ft / pxl : 0,
        row: RunRow = { r, ft };
      if (px && leds != null) {
        if (cc.lit === 0) {
          VV.feeds.push({ p: first });
          cc.feeds++;
          cc.marks++;
        }
        const ob = cc.outs.at(-1) as Output;
        row.out = cc.outs.length;
        row.leds = leds;
        row.start = cc.idx;
        row.stop = cc.idx + leds;
        cc.idx += leds;
        cc.leds += leds;
        ob.leds += leds;
        ob.len += leds;
        cc.segs.push({ n: r.name, start: row.start, stop: row.stop });
        if (s.inject > 0) {
          let acc = cc.cum;
          for (let j = 1; j < pts.length; j++) {
            const a = pts[j - 1],
              b = pts[j];
            const L = dist(a, b) * f;
            if (L <= 0) continue;
            if (cc.next < acc + L) {
              const cnt = Math.ceil((acc + L - cc.next) / s.inject),
                show = Math.max(0, Math.min(cnt, 5000 - cc.marks));
              for (let q = 0; q < show; q++) {
                const t = (cc.next + q * s.inject - acc) / L;
                VV.feeds.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] });
              }
              cc.marks += show;
              cc.feeds += cnt;
              cc.next += cnt * s.inject;
            }
            acc += L;
          }
          cc.cum = acc;
        }
      } else if (!px) {
        const sf = Math.max(1, s.strandFt),
          mc = Math.max(1, Math.round(s.maxChain));
        const n = Math.ceil(ft / sf);
        row.strands = n;
        cc.strands += n;
        const j0 = (mc - (cc.chain % mc)) % mc,
          cnt = n > j0 ? Math.ceil((n - j0) / mc) : 0,
          show = Math.max(0, Math.min(cnt, 5000 - cc.marks));
        for (let q = 0; q < show; q++) {
          const j = j0 + q * mc;
          VV.feeds.push({ p: f > 0 ? pointAt(pts, (j * sf) / f) : first });
        }
        cc.marks += show;
        cc.feeds += cnt;
        cc.chain += n;
      }
      cc.lit += ft;
      VV.runs.push(row);
    }
  });
  const bd = BOARDS[s.board] || BOARDS.esp32;
  for (const c of out.ctrls) {
    if (px) {
      const ampsMax = (c.leds * s.ma) / 1000;
      const amps = (ampsMax * s.bright) / 100;
      const need = amps * (1 + s.headroom / 100);
      const list = PSU[s.volts] || PSU[12] || [];
      const fitA = list.find((a) => a >= need);
      const top = list.at(-1) as number;
      const psu = c.leds ? (fitA ? { n: 1, a: fitA } : { n: Math.ceil(need / top), a: top }) : null;
      const budget = psu ? psu.a * psu.n * 1000 * 0.85 : 0;
      const abl = Math.floor(budget / 100) * 100;
      for (const o of c.outs) {
        const share = c.idx ? Math.floor((budget * o.len) / c.idx / 100) * 100 : 0;
        o.share = share;
        o.lowMa = share < MIN_OUT_MA;
        o.maxpwr = Math.min(65000, Math.max(MIN_OUT_MA, share));
      }
      const m = ledMemory(c, s, bd);
      const memKB = Math.max(m.uiKB, m.bootKB - 1);
      Object.assign(c, {
        ampsMax,
        amps,
        watts: amps * s.volts,
        need,
        psu,
        abl,
        mem: m,
        memKB,
        memPct: (memKB / bd.mem) * 100,
        overMem: m.fail >= 0 || m.overUI,
        overPerOut: c.outs.some((o) => o.len > MAX_PER_OUT),
        i2s: m.i2sOuts > 0,
        ablCapped:
          c.outs.length > 1 ? c.outs.some((o) => (o.share as number) > 65000) : abl > 65000,
        ablOver: false,
        segLimit: Math.min(s.maxSeg, bd.seg),
        tooManyOuts: c.outs.length > Math.min(s.maxOutputs, bd.dig),
        overBoard: c.outs.length > bd.dig,
        overMax: c.idx > bd.max,
        overSeg: c.segs.length > Math.min(s.maxSeg, bd.seg),
      });
    } else {
      c.watts = c.strands * s.strandW;
      c.circuits = c.watts > 0 ? Math.ceil(c.watts / 1440) : 0;
    }
  }
  return out;
}
