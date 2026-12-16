import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compute } from '../../src/compute.ts';
import { NUMS } from '../../src/config.ts';
import { normProject, normPt, normView, num, okId } from '../../src/normalize.ts';
import { normSettings } from '../../src/settings.ts';
import type { NumKey } from '../../src/types.ts';

describe('input validation and normalization', () => {
  it('validates IDs, numbers, and points', () => {
    expect(okId('abc_123-Z')).toBe(true);
    expect(okId('')).toBe(false);
    expect(okId('bad<script>')).toBe(false);
    expect(okId('a'.repeat(41))).toBe(false);

    expect(num(50, 0, 100)).toBe(50);
    expect(num(-5, 0, 100)).toBe(0);
    expect(num(999, 0, 100)).toBe(100);
    expect(num('nope', 0, 100, 42)).toBe(42);

    expect(normPt([10, 20])).toEqual([10, 20]);
    expect(normPt([1e9, -1e9])).toEqual([1e5, -1e5]);
    expect(normPt(['bad', 20])).toBeNull();
    expect(normPt([1])).toBeNull();
  });

  it('clamps and sanitizes every settings field', () => {
    const s = normSettings({
      mode: 'hacked',
      preset: 'unknown',
      volts: 15,
      dens: -5,
      unit: 'cubits',
      ma: 9999,
      bright: 500,
      headroom: -10,
      inject: 0.4,
      reel: 0,
      jumpMax: 0,
      slack: 999,
      strandFt: 0,
      strandW: 0,
      maxChain: 10.7,
      board: 'quantum',
      maxSeg: 999,
      ledsPerPin: 99999,
      maxOutputs: 99,
      nullPx: 0,
      rgbw: 'yes',
    });

    expect(s.mode).toBe('pixel');
    expect(s.preset).toBe('custom');
    expect(s.volts).toBe(12);
    expect(s.unit).toBe('spacing_in');
    expect(s.board).toBe('esp32');
    expect(s.inject).toBe(1);
    expect(s.maxChain).toBe(11);
    expect(s.maxSeg).toBe(64);
    expect(s.ledsPerPin).toBe(2048);
    expect(s.maxOutputs).toBe(16);
    expect(s.nullPx).toBe(false);
    expect(s.rgbw).toBe(true);
    for (const k of Object.keys(NUMS) as NumKey[]) {
      const [lo, hi] = NUMS[k];
      expect(s[k]).toBeGreaterThanOrEqual(lo);
      expect(s[k]).toBeLessThanOrEqual(hi);
    }
  });

  it('rejects malformed projects and caps huge arrays', () => {
    expect(normProject(null)).toBeNull();
    expect(normProject({})).toBeNull();
    expect(normView(null)).toBeNull();

    const huge = {
      id: '<script>alert(1)</script>',
      name: 'x'.repeat(200),
      views: Array.from({ length: 60 }, (_, vi) => ({
        id: `bad id ${vi}`,
        name: 'v'.repeat(100),
        newCtrl: false,
        cal: { a: [0, 0], b: [0.5, 0], ft: 10 }, // dist < 1 -> rejected
        runs: Array.from({ length: 350 }, () => ({
          id: 'bad<id>',
          name: 'r'.repeat(100),
          kind: 'invalid',
          pts: Array.from({ length: 250 }, (_, pi) => [pi, pi]),
        })),
      })),
    };

    const p = normProject(huge);
    expect(p).not.toBeNull();
    if (!p) return;
    expect(okId(p.id)).toBe(true);
    expect(p.name.length).toBe(60);
    expect(p.views.length).toBe(40);
    expect(p.views[0].newCtrl).toBe(true);
    expect(p.views[0].cal).toBeNull();
    expect(p.views[0].name.length).toBe(40);
    expect(p.views[0].runs.length).toBe(300);
    expect(p.views[0].runs[0].pts.length).toBe(200);
    expect(p.views[0].runs[0].kind).toBe('other');
    expect(p.views[0].runs[0].name.length).toBe(60);
  });

  it('never throws on arbitrary input and always yields a computable project (property)', () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const s = normSettings(raw);
        for (const k of Object.keys(NUMS) as NumKey[]) {
          const [lo, hi] = NUMS[k];
          expect(s[k]).toBeGreaterThanOrEqual(lo);
          expect(s[k]).toBeLessThanOrEqual(hi);
        }
        const p = normProject(raw);
        if (p) {
          expect(okId(p.id)).toBe(true);
          expect(() => compute(p)).not.toThrow();
        }
      }),
      { numRuns: 100 },
    );
  });
});
