import { defSettings } from './settings.ts';
import { optimize } from './optimize.ts';
import type { Project } from './types.ts';
import { uid } from './util.ts';

/** The built-in sample house, with its runs already in best order. */
export function sampleProject(): Project {
  const vid = uid();
  const p: Project = {
    v: 1,
    id: uid(),
    name: 'Sample house',
    updated: 0,
    sample: true,
    settings: defSettings(),
    views: [
      {
        id: vid,
        name: 'Front',
        sample: true,
        w: 1400,
        h: 900,
        newCtrl: true,
        cal: { a: [880, 722], b: [1160, 722], ft: 16 },
        start: [1232, 712],
        runs: [
          {
            id: uid(),
            name: 'Left window',
            kind: 'window',
            pts: [
              [290, 500],
              [400, 500],
              [400, 620],
              [290, 620],
              [290, 500],
            ],
            rev: false,
            ovr: null,
          },
          {
            id: uid(),
            name: 'Main roofline',
            kind: 'roof',
            pts: [
              [190, 420],
              [520, 230],
              [850, 420],
            ],
            rev: false,
            ovr: null,
          },
          {
            id: uid(),
            name: 'Garage roofline',
            kind: 'roof',
            pts: [
              [850, 475],
              [1020, 390],
              [1240, 500],
            ],
            rev: false,
            ovr: null,
          },
          {
            id: uid(),
            name: 'Right window',
            kind: 'window',
            pts: [
              [640, 500],
              [750, 500],
              [750, 620],
              [640, 620],
              [640, 500],
            ],
            rev: false,
            ovr: null,
          },
        ],
      },
    ],
  };
  optimize(p.views[0]);
  return p;
}

export const emptyProject = (): Project => ({
  v: 1,
  id: uid(),
  name: 'House plan ' + new Date().toLocaleDateString(),
  updated: Date.now(),
  settings: defSettings(),
  views: [],
});
