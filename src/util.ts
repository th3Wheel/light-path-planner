import type { Pt } from './types.ts';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Coerce an untrusted value (imported file, storage, model output) to text exactly as `String()` does,
 * so an object becomes "[object Object]" rather than being rejected.
 */
export const toText = (x: unknown): string => String(x);

/** Escape text for use in HTML. Every user string reaches HTML through this or `textContent`. */
export const esc = (s: unknown): string =>
  toText(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

export const uid = (): string =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const fmt = (x: number | null | undefined, d = 0): string =>
  x == null || !isFinite(x)
    ? '–'
    : Number(x).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
