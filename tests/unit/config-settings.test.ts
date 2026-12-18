import { assertProperty } from './helpers.ts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BOARDS,
  KINDS,
  MAX_LEDMA,
  MAX_PER_OUT,
  MIN_OUT_MA,
  NUMS,
  PRESETS,
  PSU,
  isBoardId,
  isKind,
  isPresetId,
} from '../../src/config.ts';
import { defSettings, normSettings } from '../../src/settings.ts';
import type { BoardId, NumKey } from '../../src/types.ts';

const numKeys = Object.keys(NUMS) as NumKey[];

describe('config (WLED 16.0.1, ADR-0002)', () => {
  it('LPP-T-CFG-001 segment limits per board match ADR-0002', () => {
    const seg = (b: BoardId) => BOARDS[b].seg;
    expect(seg('esp8266')).toBe(16);
    expect(seg('esp8266dma')).toBe(16);
    expect(seg('esp32')).toBe(32);
    expect(seg('s3')).toBe(32);
    expect(seg('s2')).toBe(32);
    expect(seg('esp32p')).toBe(64);
    expect(seg('s3p')).toBe(64);
  });

  it('LPP-T-CFG-002 per-output and per-LED current limits match ADR-0002', () => {
    expect(MAX_PER_OUT).toBe(2048);
    expect(MIN_OUT_MA).toBe(250);
    expect(MAX_LEDMA).toBe(254);
    expect(NUMS.ledsPerPin[1]).toBe(MAX_PER_OUT);
  });

  it('LPP-T-CFG-003 the id guards reject inherited and unknown keys', () => {
    for (const k of ['constructor', 'toString', '__proto__', 'nope', '', 5, null]) {
      expect(isBoardId(k)).toBe(false);
      expect(isPresetId(k)).toBe(false);
      expect(isKind(k)).toBe(false);
    }
    expect(isBoardId('s3')).toBe(true);
    expect(isPresetId('ws2811')).toBe(true);
    expect(isKind('roof')).toBe(true);
  });

  it('LPP-T-CFG-004 every numeric setting has lo <= hi and each preset sits inside its range', () => {
    for (const k of numKeys) expect(NUMS[k][0]).toBeLessThanOrEqual(NUMS[k][1]);
    for (const p of Object.values(PRESETS)) {
      expect(p.dens).toBeGreaterThanOrEqual(NUMS.dens[0]);
      expect(p.dens).toBeLessThanOrEqual(NUMS.dens[1]);
      expect(p.ma).toBeGreaterThanOrEqual(NUMS.ma[0]);
      expect(p.ma).toBeLessThanOrEqual(NUMS.ma[1]);
      expect(PSU[p.volts]).toBeDefined();
    }
  });

  it('LPP-T-CFG-005 supply sizes ascend for each voltage', () => {
    for (const list of Object.values(PSU)) {
      expect([...list].sort((a, b) => a - b)).toEqual(list);
    }
  });

  it('LPP-T-CFG-006 every kind has a label and a colour', () => {
    for (const [label, color] of Object.values(KINDS)) {
      expect(label.length).toBeGreaterThan(0);
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('settings', () => {
  it('LPP-T-SET-001 defaults match the documented starting values', () => {
    const d = defSettings();
    expect(d).toMatchObject({
      mode: 'pixel',
      board: 'esp32',
      ledsPerPin: 800,
      maxOutputs: 4,
      maxSeg: 32,
      bright: 60,
      headroom: 20,
      volts: 12,
      rgbw: false,
    });
  });

  it('LPP-T-SET-002 defSettings returns an independent object each time', () => {
    const a = defSettings();
    a.bright = 1;
    expect(defSettings().bright).toBe(60);
  });

  it('LPP-T-SET-003 non-object input gives the defaults', () => {
    for (const x of [null, undefined, 5, 'x', true]) expect(normSettings(x)).toEqual(defSettings());
  });

  it('LPP-T-SET-004 every numeric setting is clamped into its range and finite', async () => {
    await assertProperty(
      fc.property(
        fc.constantFrom(...numKeys),
        fc.oneof(
          fc.double({ noNaN: false }),
          fc.string(),
          fc.constant(null),
          fc.constant(undefined),
          fc.constant({}),
        ),
        (k, v) => {
          const out = normSettings({ [k]: v });
          const [lo, hi] = NUMS[k];
          expect(Number.isFinite(out[k])).toBe(true);
          expect(out[k]).toBeGreaterThanOrEqual(lo);
          expect(out[k]).toBeLessThanOrEqual(hi);
        },
      ),
    );
  });

  it('LPP-T-SET-005 unknown choice values fall back to safe ones', () => {
    const out = normSettings({
      volts: 9,
      board: 'constructor',
      unit: 'furlongs',
      mode: 'laser',
      preset: 'nope',
    });
    expect(out.volts).toBe(12);
    expect(out.board).toBe('esp32');
    expect(out.unit).toBe('spacing_in');
    expect(out.mode).toBe('pixel');
    expect(out.preset).toBe('custom');
  });

  it('LPP-T-SET-006 an injection spacing between 0 and 1 is raised to 1 and counts are whole', () => {
    expect(normSettings({ inject: 0.4 }).inject).toBe(1);
    expect(normSettings({ inject: 0 }).inject).toBe(0);
    const out = normSettings({ maxChain: 7.6, maxSeg: 3.2, ledsPerPin: 99.5, maxOutputs: 2.5 });
    for (const k of ['maxChain', 'maxSeg', 'ledsPerPin', 'maxOutputs'] as const) {
      expect(Number.isInteger(out[k])).toBe(true);
    }
  });
});
