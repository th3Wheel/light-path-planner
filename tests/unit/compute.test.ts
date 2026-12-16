import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compute, isPixel, segJson } from '../../src/compute.ts';
import { BOARDS, MIN_OUT_MA } from '../../src/config.ts';
import { defSettings } from '../../src/settings.ts';
import type { Project, Run, Settings, View } from '../../src/types.ts';

function makeProject(views: View[], overrides: Partial<Settings> = {}): Project {
  return {
    v: 1,
    id: 'p1',
    name: 'Test house',
    updated: 1,
    settings: { ...defSettings(), ...overrides },
    views,
  };
}

function makeView(id: string, runs: Run[], extra: Partial<View> = {}): View {
  return {
    id,
    name: id,
    w: 1000,
    h: 800,
    newCtrl: true,
    cal: { a: [0, 0], b: [100, 0], ft: 10 }, // 10 px/ft
    start: [0, 0],
    runs,
    ...extra,
  };
}

function makeRun(id: string, x1: number, x2: number, ovr: number | null = null): Run {
  return {
    id,
    name: `Run ${id}`,
    kind: 'roof',
    pts: [
      [x1, 0],
      [x2, 0],
    ],
    rev: false,
    ovr,
  };
}

describe('compute', () => {
  it('computes lengths from calibration, respects overrides, and tracks unmeasured runs', () => {
    const p = makeProject([
      makeView('v1', [makeRun('a', 0, 100), makeRun('b', 100, 200, 25)]),
      makeView('v2', [makeRun('c', 0, 100)], { newCtrl: false, cal: null, start: null }),
    ]);
    const res = compute(p);
    expect(res.views.v1.runs[0].ft).toBeCloseTo(10, 6);
    expect(res.views.v1.runs[1].ft).toBe(25);
    expect(res.views.v2.runs[0].ft).toBeNull();
    expect(res.ctrls[0].unknown).toBe(1);
    expect(res.ctrls[0].unknownLinks).toBe(1);
  });

  it('splits outputs at ledsPerPin, numbers LEDs sequentially, and reserves null pixels / skips', () => {
    // 10 px/ft, spacing_in=4 => 3 LEDs/ft.
    // Run 1: 100 ft = 300 LEDs, starts at x=0 (jump 0)
    // Run 2: starts at x=3000 => jump = (3000 - 1000)/10 = 200 ft > jumpMax(15) => mid-output null pixel!
    // Run 3: 300 LEDs => exceeds ledsPerPin(650) => starts output 2 with data line from ctrl(0,0) to x=4000 => 400 ft > 15 => skip=1
    const p = makeProject(
      [
        makeView('v1', [
          makeRun('r1', 0, 1000), // 100 ft -> 300 LEDs
          makeRun('r2', 3000, 4000), // 100 ft -> 300 LEDs, 200 ft jump -> 1 null pixel
          makeRun('r3', 4000, 5000), // 100 ft -> 300 LEDs, new output, 400 ft data line -> skip=1
        ]),
      ],
      { ledsPerPin: 650, jumpMax: 15, nullPx: true },
    );
    const res = compute(p);
    const c = res.ctrls[0];
    expect(isPixel(c)).toBe(true);
    expect(c.outs.length).toBe(2);
    expect(c.nulls).toBe(1);
    expect(c.skips).toBe(1);
    expect(c.outs[0]).toMatchObject({ start: 0, leds: 600, len: 601, skip: 0, first: true });
    expect(c.outs[1]).toMatchObject({ start: 601, leds: 300, len: 300, skip: 1, first: false });
    expect(c.outs[1].dataKnown).toBe(true);
    expect(c.outs[1].dataFt).toBeCloseTo(400, 6);
    expect(c.segs).toEqual([
      { n: 'Run r1', start: 0, stop: 300 },
      { n: 'Run r2', start: 301, stop: 601 },
      { n: 'Run r3', start: 601, stop: 901 },
    ]);
  });

  it('sizes PSU, current limiter, and per-output maxpwr with WLED bounds', () => {
    const p = makeProject([makeView('v1', [makeRun('r1', 0, 1000, 100)])], {
      volts: 12,
      unit: 'per_ft',
      dens: 10,
      ma: 50,
      bright: 60,
      headroom: 20,
    });
    const res = compute(p);
    const c = res.ctrls[0];
    if (!isPixel(c)) throw new Error('expected pixel controller');
    // 1000 LEDs * 50 mA = 50 A max; at 60% = 30 A; with 20% headroom = 36 A -> 40 A PSU
    expect(c.leds).toBe(1000);
    expect(c.ampsMax).toBeCloseTo(50, 6);
    expect(c.amps).toBeCloseTo(30, 6);
    expect(c.need).toBeCloseTo(36, 6);
    expect(c.psu).toEqual({ n: 1, a: 40 });
    expect(c.abl).toBe(34000);
    expect(c.outs[0].maxpwr).toBeGreaterThanOrEqual(MIN_OUT_MA);
  });

  it('computes plain light string mode strands, watts, circuits, and outlet feeds', () => {
    const p = makeProject([makeView('v1', [makeRun('r1', 0, 100, 100)])], {
      mode: 'string',
      strandFt: 25,
      strandW: 500,
      maxChain: 2,
    });
    const res = compute(p);
    const c = res.ctrls[0];
    expect(isPixel(c)).toBe(false);
    expect(c.strands).toBe(4);
    expect(c.watts).toBe(2000);
    expect(c.circuits).toBe(2); // ceil(2000 / 1440)
    expect(c.feeds).toBe(2); // 4 strands / maxChain 2
  });

  it('generates valid WLED segment JSON with stop:0 clears up to board limit', () => {
    const p = makeProject([makeView('v1', [makeRun('a', 0, 100), makeRun('b', 100, 200)])], {
      board: 'esp8266',
      maxSeg: 32,
    });
    const res = compute(p);
    const parsed = JSON.parse(segJson(res.ctrls[0], p.settings)) as {
      on: boolean;
      seg: { id: number; start?: number; stop: number; n?: string }[];
    };
    expect(parsed.on).toBe(true);
    expect(parsed.seg).toHaveLength(BOARDS.esp8266.seg);
    expect(parsed.seg[0]).toEqual({ id: 0, start: 0, stop: 30, n: 'Run a' });
    expect(parsed.seg[1]).toEqual({ id: 1, start: 30, stop: 60, n: 'Run b' });
    for (let k = 2; k < 16; k++) {
      expect(parsed.seg[k]).toEqual({ id: k, stop: 0 });
    }
  });

  it('[LPP-REG-007] caps huge lengths and feed markers so compute never freezes', () => {
    const p = makeProject(
      [makeView('v1', [makeRun('huge1', 0, 1000, 50000), makeRun('huge2', 0, 1000, 50000)])],
      { inject: 1 },
    );
    const res = compute(p);
    const c = res.ctrls[0];
    expect(c.capped).toBe(2);
    expect(res.views.v1.runs[0].ft).toBe(10000);
    expect(c.marks).toBeLessThanOrEqual(5000);
    expect(res.views.v1.feeds.length).toBeLessThanOrEqual(5000);
  });

  it('maintains segment and output invariants across random pixel plans (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 1, max: 200, noNaN: true }), { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 50, max: 1000 }),
        fc.boolean(),
        (lengths, ledsPerPin, nullPx) => {
          const runs = lengths.map((len, i) => makeRun(`r${i}`, i * 100, i * 100 + 50, len));
          const p = makeProject([makeView('v1', runs)], { ledsPerPin, nullPx });
          const res = compute(p);
          const c = res.ctrls[0];
          expect(isPixel(c)).toBe(true);
          const sumOutLen = c.outs.reduce((acc, o) => acc + o.len, 0);
          expect(sumOutLen).toBe(c.idx);
          let prevStop = 0;
          for (const g of c.segs) {
            expect(g.start).toBeGreaterThanOrEqual(prevStop);
            expect(g.stop).toBeGreaterThan(g.start);
            expect(g.stop).toBeLessThanOrEqual(c.idx);
            prevStop = g.stop;
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});
