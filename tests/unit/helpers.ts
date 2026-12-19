import * as fc from 'fast-check';
import { defSettings } from '../../src/settings.ts';
import type { Controller, Project, Pt, Run, Settings, View } from '../../src/types.ts';

export const run = (name: string, pts: Pt[], extra: Partial<Run> = {}): Run => ({
  id: name.replace(/\W/g, '_'),
  name,
  kind: 'other',
  pts,
  rev: false,
  ovr: null,
  ...extra,
});

/** A view calibrated so that 10 px = 1 ft (a=[0,0], b=[100,0], 10 ft). */
export const view = (id: string, runs: Run[], extra: Partial<View> = {}): View => ({
  id,
  name: id,
  w: 1000,
  h: 750,
  sample: false,
  newCtrl: false,
  linkFt: null,
  cal: { a: [0, 0], b: [100, 0], ft: 10 },
  start: null,
  runs,
  ...extra,
});

export const project = (views: View[], settings: Partial<Settings> = {}): Project => ({
  v: 1,
  id: 'p1',
  name: 'test',
  updated: 0,
  settings: { ...defSettings(), ...settings },
  views,
});

/** Outputs of the given lengths, enough of a controller for `ledMemory`. */
export const outputs = (lens: number[], skip = 0): Pick<Controller, 'outs'> => ({
  outs: lens.map((len, i) => ({
    start: 0,
    leds: len,
    len,
    skip,
    dataFt: null,
    dataKnown: false,
    why: '',
    first: i === 0,
  })),
});

/** Run a fast-check property; await it so a counterexample fails the test. */
export const assertProperty = async (
  property: Parameters<typeof fc.assert>[0],
  params?: fc.Parameters<unknown>,
): Promise<void> => {
  await fc.assert(property, params);
};
