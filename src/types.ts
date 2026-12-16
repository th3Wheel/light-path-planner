export type Pt = [number, number];

export type Kind =
  'roof' | 'eave' | 'window' | 'door' | 'column' | 'rail' | 'walk' | 'tree' | 'other';
export type Unit = 'per_m' | 'per_ft' | 'spacing_in';
export type Mode = 'pixel' | 'string';
export type BoardId = 'esp32' | 'esp32p' | 's3' | 's3p' | 's2' | 'c3' | 'esp8266' | 'esp8266dma';
export type PresetId = 'ws2811' | 'puck24' | 'ws2815' | 'ws2812' | 'sk6812';

export interface Preset {
  name: string;
  volts: number;
  dens: number;
  unit: Unit;
  ma: number;
  reel: number;
  inject: number;
  rgbw: boolean;
}

export interface Board {
  name: string;
  seg: number;
  dig: number;
  rmt: number;
  i2s: number;
  par: number;
  dma?: number;
  max: number;
  mem: number;
}

export interface Settings {
  mode: Mode;
  preset: PresetId | 'custom';
  /** Present because the default is cloned from a preset; kept for compatibility with saved projects. */
  name?: string;
  volts: number;
  dens: number;
  unit: Unit;
  ma: number;
  reel: number;
  inject: number;
  rgbw: boolean;
  bright: number;
  headroom: number;
  jumpMax: number;
  nullPx: boolean;
  slack: number;
  strandFt: number;
  strandW: number;
  maxChain: number;
  board: BoardId;
  maxSeg: number;
  ledsPerPin: number;
  maxOutputs: number;
}

/** Settings fields that hold a number and are clamped by `normSettings`. */
export type NumKey =
  | 'volts'
  | 'dens'
  | 'ma'
  | 'bright'
  | 'headroom'
  | 'inject'
  | 'reel'
  | 'jumpMax'
  | 'slack'
  | 'strandFt'
  | 'strandW'
  | 'maxChain'
  | 'maxSeg'
  | 'ledsPerPin'
  | 'maxOutputs';

export interface Run {
  id: string;
  name: string;
  kind: Kind;
  pts: Pt[];
  rev: boolean;
  ovr: number | null;
}

export interface Calibration {
  a: Pt;
  b: Pt;
  ft: number;
}

export interface View {
  id: string;
  name: string;
  w: number;
  h: number;
  sample?: boolean;
  asset?: string | undefined;
  newCtrl: boolean;
  linkFt?: number | null;
  cal: Calibration | null;
  start: Pt | null;
  runs: Run[];
}

export interface Project {
  v: 1;
  id: string;
  name: string;
  updated: number;
  sample?: boolean;
  settings: Settings;
  views: View[];
}

// ---- results of `compute` ----

export interface Jump {
  a: Pt;
  b: Pt;
  ft: number | null;
  warn: boolean;
  out?: boolean;
}

export interface RunRow {
  r: Run;
  ft: number | null;
  out?: number;
  leds?: number | null;
  start?: number;
  stop?: number;
  strands?: number;
}

export interface ViewCalc {
  runs: RunRow[];
  jumps: Jump[];
  feeds: { p: Pt }[];
  k: number | null;
}

export type OutputWhy = '' | 'other' | 'noctrl' | 'noscale';

export interface Output {
  start: number;
  leds: number;
  len: number;
  skip: number;
  dataFt: number | null;
  dataKnown: boolean;
  why: OutputWhy;
  first: boolean;
  share?: number;
  lowMa?: boolean;
  maxpwr?: number;
}

export interface Segment {
  n: string;
  start: number;
  stop: number;
}

export interface LedMemory {
  uiKB: number;
  bootKB: number;
  dmaKB: number;
  fail: number;
  overUI: boolean;
  i2sOuts: number;
}

export interface Psu {
  n: number;
  a: number;
}

/** Fields only set on a controller in smart-pixel mode. */
export interface PixelFields {
  ampsMax: number;
  amps: number;
  watts: number;
  psu: Psu | null;
  need: number;
  abl: number;
  mem: LedMemory;
  memKB: number;
  memPct: number;
  overMem: boolean;
  overPerOut: boolean;
  i2s: boolean;
  ablCapped: boolean;
  ablOver: boolean;
  segLimit: number;
  tooManyOuts: boolean;
  overBoard: boolean;
  overMax: boolean;
  overSeg: boolean;
}

export interface Controller {
  name: string;
  views: string[];
  ctrlView: string;
  ctrlPt: Pt | null;
  leds: number;
  lit: number;
  cum: number;
  next: number;
  strands: number;
  chain: number;
  feeds: number;
  segs: Segment[];
  outs: Output[];
  capped: number;
  marks: number;
  jump: number;
  unknown: number;
  unknownJumps: number;
  unknownLinks: number;
  flagged: number;
  nulls: number;
  skips: number;
  idx: number;
  bigRuns: string[];
  /** Plain-light-string mode */
  watts?: number;
  circuits?: number;
}

export type PixelController = Controller & PixelFields & { watts: number };

export interface Computed {
  views: Record<string, ViewCalc>;
  ctrls: Controller[];
}
