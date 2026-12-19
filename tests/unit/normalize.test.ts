import { assertProperty } from './helpers.ts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compute } from '../../src/compute.ts';
import { normProject, normPt, normView, num, okId } from '../../src/normalize.ts';
import { esc } from '../../src/util.ts';

describe('normalize', () => {
  it('LPP-T-NRM-001 num clamps into range and uses the default for non-numbers', () => {
    expect(num(5, 0, 10)).toBe(5);
    expect(num(-3, 0, 10)).toBe(0);
    expect(num(99, 0, 10)).toBe(10);
    expect(num('7', 0, 10)).toBe(7);
    expect(num('abc', 0, 10, 4)).toBe(4);
    expect(num(NaN, 0, 10)).toBeNull();
    expect(num(Infinity, 0, 10, 2)).toBe(2);
  });

  it('LPP-T-NRM-002 okId accepts only short plain ids', () => {
    expect(okId('abc_DEF-123')).toBe(true);
    for (const x of ['', 'a b', 'a/b', '<x>', 'x'.repeat(41), 5, null, undefined, {}]) {
      expect(okId(x)).toBe(false);
    }
  });

  it('LPP-T-NRM-003 normPt needs two finite coordinates and clamps them', () => {
    expect(normPt([1, 2])).toEqual([1, 2]);
    expect(normPt(['3', '4'])).toEqual([3, 4]);
    expect(normPt([1e9, -1e9])).toEqual([1e5, -1e5]);
    for (const x of [[1], ['a', 1], [NaN, 1], null, 'xy', {}]) expect(normPt(x)).toBeNull();
  });

  it('LPP-T-NRM-004 normView rejects non-objects and clamps sizes and names', () => {
    expect(normView(null)).toBeNull();
    expect(normView('x')).toBeNull();
    const v = normView({ w: 1e9, h: -5, name: 'n'.repeat(100) });
    expect(v?.w).toBe(20000);
    expect(v?.h).toBe(1);
    expect(v?.name.length).toBe(40);
  });

  it('LPP-T-NRM-005 normView drops runs with fewer than two valid points and caps point and run counts', () => {
    const many = Array.from({ length: 300 }, (_, i) => [i, i]);
    const v = normView({
      runs: [
        { pts: [[0, 0]] },
        { pts: [[0, 0], 'bad', null] },
        { pts: many },
        ...Array.from({ length: 400 }, () => ({
          pts: [
            [0, 0],
            [1, 1],
          ],
        })),
      ],
    });
    expect(v?.runs.every((r) => r.pts.length >= 2 && r.pts.length <= 200)).toBe(true);
    expect(v?.runs.length).toBeLessThanOrEqual(300);
    expect(v?.runs[0]?.pts.length).toBe(200);
  });

  it('LPP-T-NRM-006 normView keeps only a calibration whose points are at least one pixel apart', () => {
    expect(normView({ cal: { a: [0, 0], b: [0.5, 0], ft: 5 } })?.cal).toBeNull();
    expect(normView({ cal: { a: [0, 0], b: [10, 0], ft: 5 } })?.cal).toEqual({
      a: [0, 0],
      b: [10, 0],
      ft: 5,
    });
    expect(normView({ cal: { a: [0, 0], b: [10, 0], ft: 0 } })?.cal?.ft).toBe(0.1);
    expect(normView({ cal: { a: [0, 0], b: [10, 0], ft: 'x' } })?.cal).toBeNull();
  });

  it('LPP-T-NRM-007 an unknown run kind becomes "other" and a zero override becomes null', () => {
    const v = normView({
      runs: [
        {
          kind: 'constructor',
          ovr: 0,
          pts: [
            [0, 0],
            [5, 5],
          ],
        },
      ],
    });
    expect(v?.runs[0]?.kind).toBe('other');
    expect(v?.runs[0]?.ovr).toBeNull();
  });

  it('LPP-T-NRM-008 normProject rejects values that are not projects', () => {
    for (const x of [null, undefined, 5, 'x', [], {}, { views: 'no' }]) {
      expect(normProject(x)).toBeNull();
    }
  });

  it('LPP-T-NRM-009 normProject marks the first view as starting a controller and caps views at 40', () => {
    const p = normProject({ views: Array.from({ length: 60 }, () => ({})) });
    expect(p?.views.length).toBe(40);
    expect(p?.views[0]?.newCtrl).toBe(true);
    expect(p?.views[1]?.newCtrl).toBe(false);
  });

  it('LPP-T-NRM-010 a hostile __proto__ key does not pollute Object.prototype', () => {
    const p = normProject(
      JSON.parse('{"__proto__":{"polluted":true},"views":[{"__proto__":{"polluted":true}}]}'),
    );
    expect(p).not.toBeNull();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((p as unknown as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('LPP-T-NRM-011 hostile names stay text and are escaped for display', () => {
    const p = normProject({
      name: '<img src=x onerror=alert(1)>',
      views: [{ name: '"><script>', runs: [] }],
    });
    expect(p?.name).toBe('<img src=x onerror=alert(1)>');
    expect(esc(p?.name)).not.toMatch(/[<>]/);
    expect(esc(p?.views[0]?.name)).not.toMatch(/[<>"]/);
  });

  it('LPP-T-NRM-012 a normalized project always computes without throwing, whatever the input', async () => {
    const leaf = fc.oneof(fc.string(), fc.double(), fc.boolean(), fc.constant(null));
    const loose = fc.record(
      {
        name: leaf,
        settings: leaf,
        views: fc.array(
          fc.record(
            {
              id: leaf,
              name: leaf,
              w: leaf,
              cal: leaf,
              start: leaf,
              linkFt: leaf,
              newCtrl: leaf,
              runs: fc.array(
                fc.record(
                  {
                    kind: leaf,
                    ovr: leaf,
                    rev: leaf,
                    pts: fc.array(fc.tuple(leaf, leaf), { maxLength: 6 }),
                  },
                  { requiredKeys: [] },
                ),
                { maxLength: 4 },
              ),
            },
            { requiredKeys: [] },
          ),
          { maxLength: 4 },
        ),
      },
      { requiredKeys: ['views'] },
    );
    await assertProperty(
      fc.property(loose, (raw) => {
        const p = normProject(raw);
        if (!p) return;
        const c = compute(p);
        for (const ctrl of c.ctrls) {
          expect(Number.isFinite(ctrl.leds)).toBe(true);
          expect(ctrl.leds).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 300 },
    );
  });
});
