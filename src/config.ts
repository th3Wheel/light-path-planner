import type { Board, BoardId, Kind, NumKey, Preset, PresetId } from './types.ts';

export const KINDS: Record<Kind, [label: string, color: string]> = {
  roof: ['Roofline', '#7dcfff'],
  eave: ['Eave / gutter', '#7aa2f7'],
  window: ['Window', '#e0af68'],
  door: ['Door', '#ff9e64'],
  column: ['Column / post', '#bb9af7'],
  rail: ['Railing / fence', '#9ece6a'],
  walk: ['Walkway', '#73daca'],
  tree: ['Tree / shrub', '#c3e88d'],
  other: ['Other', '#c0caf5'],
};

export const PRESETS: Record<PresetId, Preset> = {
  ws2811: {
    name: 'WS2811 bullet string, 12 V, 4 in spacing',
    volts: 12,
    dens: 4,
    unit: 'spacing_in',
    ma: 25,
    reel: 16.7,
    inject: 32,
    rgbw: false,
  },
  puck24: {
    name: 'Permanent track pucks, 24 V, 6 in spacing',
    volts: 24,
    dens: 6,
    unit: 'spacing_in',
    ma: 21,
    reel: 50,
    inject: 100,
    rgbw: false,
  },
  ws2815: {
    name: 'WS2815 strip, 12 V, 60 per m',
    volts: 12,
    dens: 60,
    unit: 'per_m',
    ma: 20,
    reel: 16.4,
    inject: 32,
    rgbw: false,
  },
  ws2812: {
    name: 'WS2812B strip, 5 V, 60 per m',
    volts: 5,
    dens: 60,
    unit: 'per_m',
    ma: 60,
    reel: 16.4,
    inject: 10,
    rgbw: false,
  },
  sk6812: {
    name: 'SK6812 RGBW strip, 5 V, 60 per m',
    volts: 5,
    dens: 60,
    unit: 'per_m',
    ma: 80,
    reel: 16.4,
    inject: 10,
    rgbw: true,
  },
};

/** Supply sizes (amps) by voltage. */
export const PSU: Record<number, number[]> = {
  5: [10, 20, 30, 40, 60, 70],
  12: [5, 10, 15, 20, 30, 33, 40, 50],
  24: [5, 10, 15, 20, 25, 30],
};

/** [min, max] for every numeric setting. */
export const NUMS: Record<NumKey, [number, number]> = {
  volts: [5, 24],
  dens: [0.1, 1000],
  ma: [1, 500],
  bright: [1, 100],
  headroom: [0, 200],
  inject: [0, 1000],
  reel: [0.1, 1000],
  jumpMax: [1, 500],
  slack: [0, 200],
  strandFt: [1, 500],
  strandW: [0.1, 2000],
  maxChain: [1, 200],
  maxSeg: [1, 64],
  ledsPerPin: [1, 2048],
  maxOutputs: [1, 16],
};

/* WLED 16.0.1 limits by board (const.h MAX_LED_MEMORY/MAX_LEDS, FX.h MAX_NUM_SEGMENTS, RMT channels; tag v16.0.1) */
export const MAX_PER_OUT = 2048;
export const MIN_OUT_MA = 250;
export const MAX_LEDMA = 254;
export const SZ_BUS = 48;

export const BOARDS: Record<BoardId, Board> = {
  esp32: {
    name: 'ESP32, standard firmware',
    seg: 32,
    dig: 16,
    rmt: 8,
    i2s: 1,
    par: 0,
    max: 16384,
    mem: 85,
  },
  esp32p: {
    name: 'ESP32, PSRAM firmware build',
    seg: 64,
    dig: 16,
    rmt: 8,
    i2s: 1,
    par: 0,
    max: 16384,
    mem: 85,
  },
  s3: {
    name: 'ESP32-S3, standard firmware',
    seg: 32,
    dig: 12,
    rmt: 4,
    i2s: 1,
    par: 1,
    max: 16384,
    mem: 192,
  },
  s3p: {
    name: 'ESP32-S3, PSRAM firmware build',
    seg: 64,
    dig: 12,
    rmt: 4,
    i2s: 1,
    par: 1,
    max: 16384,
    mem: 192,
  },
  s2: { name: 'ESP32-S2', seg: 32, dig: 12, rmt: 4, i2s: 1, par: 0, max: 2048, mem: 28 },
  c3: { name: 'ESP32-C3', seg: 32, dig: 2, rmt: 2, i2s: 0, par: 0, max: 16384, mem: 100 },
  esp8266: {
    name: 'ESP8266, outputs on GPIO1/GPIO2',
    seg: 16,
    dig: 3,
    rmt: 3,
    i2s: 0,
    par: 0,
    max: 1536,
    mem: 8,
  },
  esp8266dma: {
    name: 'ESP8266, first output on GPIO3 (DMA)',
    seg: 16,
    dig: 3,
    rmt: 3,
    i2s: 0,
    par: 0,
    dma: 1,
    max: 1536,
    mem: 8,
  },
};

export const isBoardId = (x: unknown): x is BoardId =>
  typeof x === 'string' && Object.hasOwn(BOARDS, x);
export const isPresetId = (x: unknown): x is PresetId =>
  typeof x === 'string' && Object.hasOwn(PRESETS, x);
export const isKind = (x: unknown): x is Kind => typeof x === 'string' && Object.hasOwn(KINDS, x);
