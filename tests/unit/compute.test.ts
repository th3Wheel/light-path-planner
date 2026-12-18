import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compute, isPixel, segJson } from '../../src/compute.ts';
import { assertProperty, project, run, view } from './helpers.ts';

/* A run along the x axis; the helper view is calibrated at 10 px = 1 ft, so `ft` feet is `ft * 10` px. */
const line = (name: string, ft: number, y = 0) =>
  run(name, [
    [0, y],
    [ft * 10, y],
  ]);

const base = {
  unit: 'per_ft',
  dens: 4,
  ma: 20,
  bright: 100,
  headroom: 0,
  volts: 12,
  inject: 0,
  nullPx: false,
} as const;

const only = (p: ReturnType<typeof project>) => {
  const c = compute(p).ctrls[0];
  if (!c || !isPixel(c)) throw new Error('expected one pixel controller');
  return c;
};

describe('compute (hand-calculated expectations)', () => {
  it('LPP-T-CMP-001 a 10 ft run at 4 LEDs/ft is 40 LEDs numbered 0 to 40', () => {
    const c = only(project([view('v', [line('a', 10)])], base));
    expect(c.leds).toBe(40);
    expect(c.segs).toEqual([{ n: 'a', start: 0, stop: 40 }]);
    expect(c.outs.length).toBe(1);
  });

  it('LPP-T-CMP-002 power: 40 LEDs at 20 mA is 0.8 A, 9.6 W at 12 V, on a 5 A supply with 4200 mA budget', () => {
    const c = only(project([view('v', [line('a', 10)])], base));
    expect(c.ampsMax).toBeCloseTo(0.8, 9);
    expect(c.amps).toBeCloseTo(0.8, 9);
    expect(c.watts).toBeCloseTo(9.6, 9);
    expect(c.psu).toEqual({ n: 1, a: 5 });
    expect(c.abl).toBe(4200);
  });

  it('LPP-T-CMP-003 brightness and headroom scale the load: 50% and 20% headroom gives 0.48 A', () => {
    const c = only(project([view('v', [line('a', 10)])], { ...base, bright: 50, headroom: 20 }));
    expect(c.amps).toBeCloseTo(0.4, 9);
    expect(c.need).toBeCloseTo(0.48, 9);
  });

  it('LPP-T-CMP-004 a load above the largest supply needs several of them', () => {
    // 12 V list tops out at 50 A: 5000 LEDs at 20 mA is 100 A, so two 50 A supplies.
    const c = only(
      project(
        [
          view('v', [
            run(
              'big',
              [
                [0, 0],
                [1000, 0],
              ],
              { ovr: 1250 },
            ),
          ]),
        ],
        { ...base, ledsPerPin: 100000 },
      ),
    );
    expect(c.leds).toBe(5000);
    expect(c.psu).toEqual({ n: 2, a: 50 });
  });

  it('LPP-T-CMP-005 a run that would overflow ledsPerPin starts a second output', () => {
    const c = only(
      project([view('v', [line('a', 10), line('b', 10, 50)])], { ...base, ledsPerPin: 50 }),
    );
    expect(c.outs.map((o) => o.len)).toEqual([40, 40]);
    expect(c.outs[1]?.start).toBe(40);
    expect(c.leds).toBe(80);
  });

  it('LPP-T-CMP-006 without a scale nothing is lit and the run is counted unknown', () => {
    const p = project([view('v', [line('a', 10)], { cal: null })], base);
    const c = compute(p).ctrls[0];
    expect(c?.leds).toBe(0);
    expect(c?.unknown).toBe(1);
    expect(c && isPixel(c) ? c.psu : 'x').toBeNull();
  });

  it('LPP-T-CMP-007 an output over 2048 LEDs is flagged', () => {
    const c = only(
      project(
        [
          view('v', [
            run(
              'long',
              [
                [0, 0],
                [100, 0],
              ],
              { ovr: 525 },
            ),
          ]),
        ],
        { ...base, ledsPerPin: 5000 },
      ),
    );
    expect(c.outs[0]?.len).toBe(2100);
    expect(c.overPerOut).toBe(true);
  });

  it('LPP-T-CMP-008 string mode: 100 ft in 25 ft strands is 4 strands, 20 W, one circuit', () => {
    const p = project(
      [
        view('v', [
          run(
            's',
            [
              [0, 0],
              [100, 0],
            ],
            { ovr: 100 },
          ),
        ]),
      ],
      { mode: 'string', strandFt: 25, strandW: 5 },
    );
    const c = compute(p).ctrls[0];
    expect(c && !isPixel(c) ? [c.strands, c.watts, c.circuits] : null).toEqual([4, 20, 1]);
  });

  it('LPP-T-CMP-009 a new photo flagged as a new controller starts a second controller', () => {
    const r = compute(
      project([view('a', [line('x', 10)]), view('b', [line('y', 10)], { newCtrl: true })], base),
    );
    expect(r.ctrls.length).toBe(2);
  });

  it('LPP-T-CMP-010 two photos on one controller continue the numbering', () => {
    const c = only(project([view('a', [line('x', 10)]), view('b', [line('y', 10)])], base));
    expect(c.segs.map((s) => [s.start, s.stop])).toEqual([
      [0, 40],
      [40, 80],
    ]);
  });

  it('LPP-T-CMP-011 numbering is contiguous from 0 to the LED total for any lengths (nullPx off)', async () => {
    await assertProperty(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 60 }), { minLength: 1, maxLength: 8 }),
        (lens) => {
          const c = only(
            project(
              [
                view(
                  'v',
                  lens.map((ft, i) => line(`r${i}`, ft, i * 5)),
                ),
              ],
              { ...base, ledsPerPin: 100000 },
            ),
          );
          let at = 0;
          for (const s of c.segs) {
            expect(s.start).toBe(at);
            expect(s.stop).toBeGreaterThan(s.start);
            at = s.stop;
          }
          expect(at).toBe(c.leds);
          expect(c.leds).toBe(lens.reduce((a, ft) => a + Math.max(1, Math.round(ft * 4)), 0));
        },
      ),
    );
  });

  it('LPP-T-CMP-012 hostile ids such as __proto__ do not throw or pollute', () => {
    const v = view('__proto__', [
      run('constructor', [
        [0, 0],
        [100, 0],
      ]),
    ]);
    expect(() => compute(project([v], base))).not.toThrow();
    expect(({} as Record<string, unknown>).views).toBeUndefined();
  });
});

describe('segJson', () => {
  it('LPP-T-SEG-001 lists the runs and pads with empty segments up to the segment limit', () => {
    const p = project([view('v', [line('a', 10)])], { ...base, maxSeg: 4 });
    const c = only(p);
    expect(JSON.parse(segJson(c, p.settings))).toEqual({
      on: true,
      seg: [
        { id: 0, start: 0, stop: 40, n: 'a' },
        { id: 1, stop: 0 },
        { id: 2, stop: 0 },
        { id: 3, stop: 0 },
      ],
    });
  });

  it('LPP-T-SEG-002 the limit is the smaller of maxSeg and the board (ESP8266 allows 16)', () => {
    const p = project([view('v', [line('a', 10)])], { ...base, maxSeg: 32, board: 'esp8266' });
    const seg = (JSON.parse(segJson(only(p), p.settings)) as { seg: unknown[] }).seg;
    expect(seg.length).toBe(16);
  });
});
