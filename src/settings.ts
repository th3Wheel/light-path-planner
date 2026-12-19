import { NUMS, PRESETS, isBoardId, isPresetId } from './config.ts';
import type { NumKey, Settings } from './types.ts';

export const defSettings = (): Settings => ({
  mode: 'pixel',
  preset: 'ws2811',
  ...structuredClone(PRESETS.ws2811),
  bright: 60,
  headroom: 20,
  jumpMax: 15,
  nullPx: true,
  slack: 10,
  strandFt: 25,
  strandW: 5,
  maxChain: 20,
  board: 'esp32',
  maxSeg: 32,
  ledsPerPin: 800,
  maxOutputs: 4,
  rgbw: false,
});

/** Rebuild settings from untrusted input: every field is checked, clamped or reset to a default. */
export function normSettings(o: unknown): Settings {
  const d = defSettings();
  // The spread is untrusted; every field is validated below before the object is returned.
  const s = { ...d, ...(o && typeof o === 'object' ? o : {}) };
  for (const k of Object.keys(NUMS) as NumKey[]) {
    const [lo, hi] = NUMS[k];
    let n = Number.parseFloat(String(s[k]));
    if (!Number.isFinite(n)) n = d[k];
    s[k] = Math.min(hi, Math.max(lo, n));
  }
  if (![5, 12, 24].includes(s.volts)) s.volts = 12;
  if (s.inject > 0 && s.inject < 1) s.inject = 1;
  s.maxChain = Math.round(s.maxChain);
  s.maxSeg = Math.round(s.maxSeg);
  s.ledsPerPin = Math.round(s.ledsPerPin);
  s.maxOutputs = Math.round(s.maxOutputs);
  if (!isBoardId(s.board)) s.board = 'esp32';
  if (!['per_m', 'per_ft', 'spacing_in'].includes(s.unit)) s.unit = 'spacing_in';
  if (!['pixel', 'string'].includes(s.mode)) s.mode = 'pixel';
  s.nullPx = !!s.nullPx;
  s.rgbw = !!s.rgbw;
  s.preset = isPresetId(s.preset) ? s.preset : 'custom';
  return s;
}
