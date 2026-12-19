import {
  BOARDS,
  KINDS,
  MAX_LEDMA,
  MAX_PER_OUT,
  MIN_OUT_MA,
  PRESETS,
  isBoardId,
  isKind,
  isPresetId,
} from './config.ts';
import { compute, isPixel, segJson } from './compute.ts';
import { oriented, plen } from './geometry.ts';
import type { HostAssets, HostDb, HostDownloads, HostSampler, HostUser } from './host.ts';
import { normProject, normPt } from './normalize.ts';
import { optimize } from './optimize.ts';
import { emptyProject, sampleProject } from './sample.ts';
import { normSettings } from './settings.ts';
import type { Computed, Preset, Project, Pt, Settings, View, ViewCalc } from './types.ts';
import { dist, esc, fmt, toText, uid } from './util.ts';

type Tool = 'select' | 'run' | 'cal' | 'start' | 'pan';
type Tab = 'plan' | 'power' | 'wled' | 'gear';
type Loose = Record<string, unknown>;
const isObj = (x: unknown): x is Loose => !!x && typeof x === 'object';
const errCode = (e: unknown): unknown => (isObj(e) ? e.code : undefined);
const errMessage = (e: unknown): string =>
  e instanceof Error ? e.message : isObj(e) ? toText(e.message ?? '') : '';

const $ = <T extends HTMLElement = HTMLElement>(s: string): T => {
  const el = document.querySelector<T>(s);
  if (!el) throw new Error('Missing element ' + s);
  return el;
};
const $opt = <T extends HTMLElement = HTMLElement>(s: string): T | null =>
  document.querySelector<T>(s);

/* ---------- state ---------- */
let P = null as Project | null,
  cur: string | null = null,
  tool: Tool = 'select',
  sel: string | null = null,
  tab: Tab = 'plan',
  drawing: Pt[] | null = null,
  calDraft: Pt | null = null,
  hover: Pt | null = null,
  deleteArm = false;
const imgs: Record<string, HTMLImageElement> = {},
  blobs: Record<string, Blob> = {},
  savedImgs = new Set<string>();
let hist: string[] = [],
  fut: string[] = [];
const view: { z: number; ox: number; oy: number; fitted: string | null } = {
  z: 1,
  ox: 0,
  oy: 0,
  fitted: null,
};
const cv = $<HTMLCanvasElement>('#cv');
const ctx = ((): CanvasRenderingContext2D => {
  const c = cv.getContext('2d');
  if (!c) throw new Error('Canvas 2D is not available');
  return c;
})();
const V = (): View | null => (P ? P.views.find((v) => v.id === cur) || P.views[0] || null : null);
/** The current project; callers run only after one is open. */
const proj = (): Project => {
  if (!P) throw new Error('No project is open');
  return P;
};
/** The current photo; callers run only while one is shown. */
const needView = (): View => {
  const v = V();
  if (!v) throw new Error('No photo is shown');
  return v;
};
let C: Computed | null = null;
const calc = (): Computed => (C = C || compute(proj()));
const pos = (x: number | null | undefined): x is number => x != null && x > 0;

/* ---------- storage ---------- */
const idb = (() => {
  let p: Promise<IDBDatabase> | undefined;
  const open = (): Promise<IDBDatabase> =>
    p ||
    (p = new Promise((res, rej) => {
      const r = indexedDB.open('light-path-planner', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('projects');
        r.result.createObjectStore('images');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error ?? new Error('Could not open the local database'));
    }));
  const tx = async (
    st: string,
    mode: IDBTransactionMode,
    fn: (o: IDBObjectStore) => IDBRequest,
  ): Promise<unknown> => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(st, mode);
      const q = fn(t.objectStore(st));
      t.oncomplete = () => res(q.result as unknown);
      t.onerror = () => rej(t.error ?? new Error('Local database error'));
    });
  };
  return {
    get: (s: string, k: string) => tx(s, 'readonly', (o) => o.get(k)),
    put: (s: string, k: string, v: unknown) => tx(s, 'readwrite', (o) => o.put(v, k)),
    del: (s: string, k: string) => tx(s, 'readwrite', (o) => o.delete(k)),
    all: (s: string) => tx(s, 'readonly', (o) => o.getAll()) as Promise<unknown[]>,
  };
})();
const cloud: { db: HostDb | null; uid: string | null; assets: HostAssets | null; ok: boolean } = {
  db: null,
  uid: null,
  assets: null,
  ok: false,
};
let saveTimer: ReturnType<typeof setTimeout> | null = null,
  saving = false,
  dirty = false;
const assetOf: Record<string, string> = {};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
function setStatus(t: string): void {
  $('#status').textContent = t;
}
function flash(t: string): void {
  setStatus(t);
  $('#live').textContent = t;
}
function scheduleSave(): void {
  if (!P) return;
  dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  const p = P;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void save(p);
  }, 900);
  setStatus('Saving…');
}
async function save(p: Project): Promise<void> {
  while (saving) await sleep(60);
  saving = true;
  if (p === P) dirty = false;
  p.updated = Date.now();
  let local = true,
    cloudOk: boolean | null = null;
  try {
    for (const v of p.views) {
      const b = blobs[v.id];
      if (b && !savedImgs.has(v.id)) {
        await idb.put('images', v.id, b);
        savedImgs.add(v.id);
      }
    }
    await idb.put('projects', p.id, structuredClone(p));
  } catch {
    local = false;
  }
  if (cloud.ok && cloud.db) {
    try {
      for (const v of p.views) {
        const known = assetOf[v.id];
        if (!v.asset && known) v.asset = known;
        const b = blobs[v.id];
        if (!v.asset && b && cloud.assets) {
          const a = await cloud.assets.upload(b);
          v.asset = a.id;
          assetOf[v.id] = a.id;
        }
      }
      await cloud.db
        .doc('data/users/' + String(cloud.uid) + '/' + p.id)
        .set({ id: p.id, name: p.name, updated: p.updated, json: JSON.stringify(p) });
      cloudOk = true;
    } catch {
      cloudOk = false;
    }
  }
  saving = false;
  if (p !== P) return;
  setStatus(
    cloudOk
      ? 'Saved to your Claude account'
      : local
        ? cloudOk === false
          ? 'Saved on this device; account save failed'
          : 'Saved on this device'
        : 'Could not save in this browser',
  );
  const i = projCache.findIndex((x) => x.id === p.id),
    row = { id: p.id, name: p.name, updated: p.updated };
  if (i >= 0) projCache[i] = row;
  else projCache.unshift(row);
  $('#projSel').innerHTML = projCache
    .map(
      (x) =>
        `<option value="${esc(x.id)}"${x.id === p.id ? ' selected' : ''}>${esc(x.name)}</option>`,
    )
    .join('');
}
async function flush(): Promise<void> {
  if (saveTimer && P) {
    clearTimeout(saveTimer);
    saveTimer = null;
    await save(P);
  }
  while (saving) await sleep(60);
}
async function listProjects(): Promise<Project[]> {
  const map = new Map<string, Project>();
  try {
    for (const p of await idb.all('projects')) {
      const n = normProject(p);
      if (n) map.set(n.id, n);
    }
  } catch {
    /* local storage unreadable: continue with whatever the account has */
  }
  if (cloud.ok && cloud.db) {
    try {
      const q = await cloud.db.collection('data/users/' + String(cloud.uid)).get();
      for (const d of q.docs) {
        let n: Project | null = null;
        try {
          const raw = d.data();
          n = normProject(
            isObj(raw) && typeof raw.json === 'string' ? (JSON.parse(raw.json) as unknown) : raw,
          );
        } catch {
          /* one unreadable account document is skipped, not fatal */
        }
        const have = n ? map.get(n.id) : undefined;
        if (n && (!have || n.updated > have.updated)) map.set(n.id, n);
      }
    } catch {
      /* account unreachable: continue with local projects */
    }
  }
  return [...map.values()].sort((a, b) => b.updated - a.updated);
}
let projCache: { id: string; name: string; updated: number }[] = [];
async function refreshProjList(): Promise<void> {
  if (!P) return;
  const list = await listProjects();
  const active = P;
  if (!active) return;
  projCache = list.map((p) => ({ id: p.id, name: p.name, updated: p.updated }));
  if (!projCache.some((p) => p.id === active.id))
    projCache.unshift({ id: active.id, name: active.name, updated: active.updated });
  $('#projSel').innerHTML = projCache
    .map(
      (p) =>
        `<option value="${esc(p.id)}"${p.id === proj().id ? ' selected' : ''}>${esc(p.name)}</option>`,
    )
    .join('');
}
async function loadImage(v: View): Promise<void> {
  if (imgs[v.id]) return;
  let src: string | null = null;
  const have = blobs[v.id];
  if (have) src = URL.createObjectURL(have);
  if (!src) {
    try {
      const b = (await idb.get('images', v.id)) as Blob | undefined;
      if (b) {
        blobs[v.id] = b;
        savedImgs.add(v.id);
        src = URL.createObjectURL(b);
      }
    } catch {
      /* no local copy of this photo: try the account, then the sample */
    }
  }
  if (!src && v.asset) src = '/_blob/' + encodeURIComponent(v.asset);
  if (!src && v.sample) {
    const b = await sampleBlob();
    blobs[v.id] = b;
    src = URL.createObjectURL(b);
  }
  if (!src) return;
  const url = src;
  await new Promise<void>((res) => {
    const im = new Image();
    im.onload = () => {
      imgs[v.id] = im;
      res();
    };
    im.onerror = () => res();
    im.src = url;
  });
  if (v.id === cur) {
    fit();
    draw();
  }
}

/* ---------- history ---------- */
function snap(): void {
  hist.push(JSON.stringify(P));
  if (hist.length > 100) hist.shift();
  fut = [];
}
function mutate(fn: () => void): void {
  snap();
  fn();
  commit();
}
function commit(): void {
  renderSoon();
  scheduleSave();
}
function undo(): void {
  const last = hist.pop();
  if (last === undefined) return;
  fut.push(JSON.stringify(P));
  P = JSON.parse(last) as Project;
  fixCur();
  commit();
}
function redo(): void {
  const next = fut.pop();
  if (next === undefined) return;
  hist.push(JSON.stringify(P));
  P = JSON.parse(next) as Project;
  fixCur();
  commit();
}
function fixCur(): void {
  const p = proj();
  for (const v of p.views) {
    const known = assetOf[v.id];
    if (!v.asset && known) v.asset = known;
  }
  if (!p.views.some((v) => v.id === cur)) {
    cur = p.views[0]?.id || null;
    view.fitted = null;
    if (V()) fit();
  }
  const v = V();
  if (v && !v.runs.some((r) => r.id === sel)) sel = null;
  if (v) void loadImage(v);
}

/* ---------- sample picture ---------- */
function sampleBlob(): Promise<Blob> {
  const W = 1400,
    H = 900,
    c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return Promise.reject(new Error('Canvas 2D is not available'));
  const sky = g.createLinearGradient(0, 0, 0, 720);
  sky.addColorStop(0, '#0b0d1a');
  sky.addColorStop(1, '#1b1e36');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  g.fillStyle = '#c0caf5';
  for (let i = 0; i < 140; i++) {
    g.globalAlpha = 0.25 + rnd() * 0.6;
    g.fillRect(rnd() * W, rnd() * 380, 1.6, 1.6);
  }
  g.globalAlpha = 1;
  g.fillStyle = '#dfe3f7';
  g.beginPath();
  g.arc(1180, 130, 34, 0, 7);
  g.fill();
  g.fillStyle = '#1b1e36';
  g.beginPath();
  g.arc(1194, 120, 30, 0, 7);
  g.fill();
  g.fillStyle = '#10161a';
  g.fillRect(0, 720, W, 180);
  g.fillStyle = '#1c1f2b';
  g.beginPath();
  g.moveTo(880, 720);
  g.lineTo(1160, 720);
  g.lineTo(1260, 900);
  g.lineTo(800, 900);
  g.fill();
  const poly = (pts: Pt[], col: string) => {
    g.fillStyle = col;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  g.fillStyle = '#262b40';
  g.fillRect(820, 480, 400, 240);
  poly(
    [
      [800, 500],
      [1020, 390],
      [1240, 500],
    ],
    '#1b1e2e',
  );
  g.fillStyle = '#2b3048';
  g.fillRect(220, 420, 600, 300);
  poly(
    [
      [190, 420],
      [520, 230],
      [850, 420],
    ],
    '#1d2033',
  );
  g.fillStyle = '#343a52';
  g.fillRect(880, 560, 280, 160);
  g.strokeStyle = '#262b40';
  g.lineWidth = 3;
  for (let y = 600; y < 720; y += 40) {
    g.beginPath();
    g.moveTo(880, y);
    g.lineTo(1160, y);
    g.stroke();
  }
  for (const x of [290, 640]) {
    g.fillStyle = '#4a3f2a';
    g.fillRect(x, 500, 110, 120);
    g.strokeStyle = '#2b3048';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x + 55, 500);
    g.lineTo(x + 55, 620);
    g.moveTo(x, 560);
    g.lineTo(x + 110, 560);
    g.stroke();
  }
  g.fillStyle = '#3b2f2a';
  g.fillRect(480, 560, 80, 160);
  g.fillStyle = '#e0af68';
  g.beginPath();
  g.arc(548, 645, 4, 0, 7);
  g.fill();
  g.fillStyle = '#14231c';
  for (const [x, w] of [
    [240, 120],
    [600, 140],
    [400, 60],
  ] as [number, number][]) {
    g.beginPath();
    g.ellipse(x + w / 2, 722, w / 2, 34, 0, Math.PI, 0);
    g.fill();
  }
  return new Promise((res, rej) =>
    c.toBlob(
      (b) => (b ? res(b) : rej(new Error('The sample photo could not be made'))),
      'image/jpeg',
      0.88,
    ),
  );
}

/* ---------- photos ---------- */
async function importFiles(files: Iterable<File> | ArrayLike<File> | null): Promise<void> {
  if (!P || !files) return;
  const list = [...(files as Iterable<File>)].filter((f) => f.type.startsWith('image/'));
  if (!list.length) return;
  if (P.sample) {
    await flush();
    P = emptyProject();
    hist = [];
    fut = [];
    void refreshProjList();
  }
  snap();
  for (const f of list) {
    try {
      const bmp = await createImageBitmap(f);
      const m = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * m);
      c.height = Math.round(bmp.height * m);
      c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
      const p = proj();
      const v: View = {
        id: uid(),
        name:
          ['Front', 'Left side', 'Back', 'Right side'][p.views.length] ||
          'Photo ' + (p.views.length + 1),
        w: c.width,
        h: c.height,
        newCtrl: p.views.length === 0,
        cal: null,
        start: null,
        runs: [],
      };
      if (b) blobs[v.id] = b;
      p.views.push(v);
      cur = v.id;
      await loadImage(v);
    } catch (e) {
      flash('One photo could not be read: ' + (errMessage(e) || 'unknown format'));
    }
  }
  sel = null;
  view.fitted = null;
  commit();
  fit();
  draw();
}
$('#takePhoto').onclick = () => $('#camIn').click();
$('#addPhoto').onclick = () => $('#fileIn').click();
for (const id of ['#camIn', '#fileIn']) {
  const input = $<HTMLInputElement>(id);
  input.onchange = () => {
    void importFiles(input.files);
    input.value = '';
  };
}
$('#stage').addEventListener('dragover', (e) => e.preventDefault());
$('#stage').addEventListener('drop', (e) => {
  e.preventDefault();
  void importFiles(e.dataTransfer?.files ?? null);
});

/* ---------- canvas view ---------- */
function size(): void {
  const r = cv.getBoundingClientRect(),
    d = devicePixelRatio || 1;
  cv.width = Math.max(1, r.width * d);
  cv.height = Math.max(1, r.height * d);
}
function fit(): void {
  const v = V();
  if (!v) return;
  const r = cv.getBoundingClientRect();
  const z = Math.min(r.width / v.w, r.height / v.h) * 0.95;
  view.z = z;
  view.ox = (r.width - v.w * z) / 2;
  view.oy = (r.height - v.h * z) / 2;
  view.fitted = v.id;
}
const toImg = (sx: number, sy: number): Pt => [(sx - view.ox) / view.z, (sy - view.oy) / view.z];
function zoomAt(f: number, sx: number, sy: number): void {
  const p = toImg(sx, sy);
  view.z = Math.min(20, Math.max(0.05, view.z * f));
  view.ox = sx - p[0] * view.z;
  view.oy = sy - p[1] * view.z;
  draw();
}
let lastW = 0;
new ResizeObserver(() => {
  size();
  const w = cv.getBoundingClientRect().width;
  const v = V();
  if (v && (view.fitted !== v.id || Math.abs(w - lastW) > 40)) fit();
  lastW = w;
  draw();
}).observe(cv);

function overlay(g: CanvasRenderingContext2D, v: View, VV: ViewCalc, u: number): void {
  const s = proj().settings;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const j of VV.jumps) {
    g.save();
    g.setLineDash([8 * u, 7 * u]);
    g.lineWidth = 2.5 * u;
    g.strokeStyle = j.warn ? '#f7768e' : '#a9b1d6';
    g.globalAlpha = 0.9;
    line(g, [j.a, j.b]);
    g.restore();
    if (j.ft != null && j.ft >= 5)
      label(
        g,
        [(j.a[0] + j.b[0]) / 2, (j.a[1] + j.b[1]) / 2],
        fmt(j.ft, 0) + (j.out ? ' ft data line' : ' ft jumper'),
        u,
        j.warn ? '#f7768e' : '#a9b1d6',
      );
  }
  VV.runs.forEach((row, i) => {
    const r = row.r,
      col = KINDS[r.kind]?.[1] || '#c0caf5',
      pts = oriented(r),
      isSel = r.id === sel;
    g.save();
    g.shadowColor = col;
    g.shadowBlur = 14 * u;
    g.strokeStyle = col;
    g.lineWidth = (isSel ? 7 : 5) * u;
    line(g, pts);
    g.restore();
    g.save();
    g.strokeStyle = '#ffffff';
    g.globalAlpha = 0.55;
    g.lineWidth = 1.4 * u;
    line(g, pts);
    g.restore();
    let bi = 1,
      bl = 0;
    for (let k = 1; k < pts.length; k++) {
      const L = dist(pts[k - 1], pts[k]);
      if (L > bl) {
        bl = L;
        bi = k;
      }
    }
    const a = pts[bi - 1],
      b = pts[bi],
      m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    g.save();
    g.translate(m[0], m[1]);
    g.rotate(ang);
    g.fillStyle = '#16161e';
    g.strokeStyle = col;
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(9 * u, 0);
    g.lineTo(-7 * u, -7 * u);
    g.lineTo(-7 * u, 7 * u);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    const txt = r.name + (row.ft != null ? ' · ' + fmt(row.ft, 0) + ' ft' : '');
    label(g, [m[0], m[1] - 18 * u], txt, u, col);
    const p0 = pts[0];
    g.save();
    g.fillStyle = col;
    g.shadowColor = col;
    g.shadowBlur = 10 * u;
    g.beginPath();
    g.arc(p0[0], p0[1], 13 * u, 0, 7);
    g.fill();
    g.restore();
    g.fillStyle = '#16161e';
    g.font = `700 ${15 * u}px "Space Grotesk",sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(i + 1), p0[0], p0[1] + u);
    if (isSel && u === 1 / view.z) {
      for (const p of r.pts) {
        g.fillStyle = '#16161e';
        g.strokeStyle = '#7dcfff';
        g.lineWidth = 2.5 * u;
        g.beginPath();
        g.arc(p[0], p[1], 7 * u, 0, 7);
        g.fill();
        g.stroke();
      }
    }
  });
  for (const f of VV.feeds) bolt(g, f.p, u, s.mode === 'pixel');
  if (v.cal) {
    g.save();
    g.strokeStyle = '#e0af68';
    g.lineWidth = 3 * u;
    g.setLineDash([4 * u, 4 * u]);
    line(g, [v.cal.a, v.cal.b]);
    g.restore();
    for (const p of [v.cal.a, v.cal.b]) {
      g.fillStyle = '#e0af68';
      g.beginPath();
      g.arc(p[0], p[1], 6 * u, 0, 7);
      g.fill();
    }
    label(
      g,
      [(v.cal.a[0] + v.cal.b[0]) / 2, (v.cal.a[1] + v.cal.b[1]) / 2 + 20 * u],
      'Scale: ' + fmt(v.cal.ft, 1) + ' ft',
      u,
      '#e0af68',
    );
  }
  if (v.start) {
    const [x, y] = v.start;
    g.save();
    g.fillStyle = '#16161e';
    g.strokeStyle = '#9ece6a';
    g.lineWidth = 3 * u;
    g.shadowColor = '#9ece6a';
    g.shadowBlur = 12 * u;
    g.beginPath();
    g.roundRect(x - 16 * u, y - 16 * u, 32 * u, 32 * u, 6 * u);
    g.fill();
    g.stroke();
    g.restore();
    g.fillStyle = '#9ece6a';
    g.font = `700 ${14 * u}px "Space Grotesk",sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const isCtrl = v.newCtrl || proj().views[0]?.id === v.id;
    g.fillText(isCtrl ? 'C' : 'IN', x, y + u);
    label(g, [x, y + 30 * u], isCtrl ? 'Controller' : 'Chain enters', u, '#9ece6a');
  }
}
function line(g: CanvasRenderingContext2D, pts: Pt[]): void {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.stroke();
}
function label(g: CanvasRenderingContext2D, p: Pt, t: string, u: number, col: string): void {
  g.font = `500 ${14 * u}px Inter,sans-serif`;
  const w = g.measureText(t).width + 14 * u,
    h = 24 * u;
  g.fillStyle = '#16161ee6';
  g.beginPath();
  g.roundRect(p[0] - w / 2, p[1] - h / 2, w, h, 6 * u);
  g.fill();
  g.strokeStyle = col;
  g.lineWidth = 1 * u;
  g.stroke();
  g.fillStyle = '#e3eaff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(t, p[0], p[1] + u);
}
function bolt(g: CanvasRenderingContext2D, p: Pt, u: number, pixel: boolean): void {
  g.save();
  g.translate(p[0], p[1]);
  g.fillStyle = '#e0af68';
  g.strokeStyle = '#16161e';
  g.lineWidth = 2 * u;
  g.shadowColor = '#e0af68';
  g.shadowBlur = 10 * u;
  g.beginPath();
  g.arc(0, 0, 11 * u, 0, 7);
  g.fill();
  g.shadowBlur = 0;
  g.fillStyle = '#16161e';
  g.beginPath();
  if (pixel) {
    g.moveTo(2 * u, -8 * u);
    g.lineTo(-5 * u, 1 * u);
    g.lineTo(0, 1 * u);
    g.lineTo(-2 * u, 8 * u);
    g.lineTo(5 * u, -1 * u);
    g.lineTo(0, -1 * u);
  } else {
    g.rect(-5 * u, -6 * u, 3 * u, 8 * u);
    g.rect(2 * u, -6 * u, 3 * u, 8 * u);
    g.rect(-6 * u, 2 * u, 12 * u, 4 * u);
  }
  g.closePath();
  g.fill();
  g.restore();
}

function draw(): void {
  const d = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const v = V();
  $('#empty').classList.toggle('show', !v);
  if (!v) return;
  ctx.setTransform(d * view.z, 0, 0, d * view.z, d * view.ox, d * view.oy);
  const im = imgs[v.id];
  if (im) ctx.drawImage(im, 0, 0, v.w, v.h);
  else {
    ctx.fillStyle = '#1e2030';
    ctx.fillRect(0, 0, v.w, v.h);
  }
  const u = 1 / view.z;
  overlay(ctx, v, calc().views[v.id] || { runs: [], jumps: [], feeds: [], k: null }, u);
  if (drawing) {
    ctx.save();
    ctx.strokeStyle = '#7dcfff';
    ctx.lineWidth = 3 * u;
    ctx.setLineDash([6 * u, 5 * u]);
    line(ctx, hover ? drawing.concat([hover]) : drawing);
    ctx.restore();
    for (const p of drawing) {
      ctx.fillStyle = '#7dcfff';
      ctx.beginPath();
      ctx.arc(p[0], p[1], 5 * u, 0, 7);
      ctx.fill();
    }
  }
  if (calDraft) {
    ctx.save();
    ctx.strokeStyle = '#e0af68';
    ctx.lineWidth = 3 * u;
    line(ctx, hover ? [calDraft, hover] : [calDraft, calDraft]);
    ctx.restore();
  }
}

/* ---------- pointer interaction ---------- */
type Hit =
  | { k: 'start' }
  | { k: 'cal'; e: 'a' | 'b' }
  | { k: 'vtx'; r: string; i: number }
  | { k: 'run'; r: string };
interface GestBase {
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  moved: boolean;
}
type Gest =
  | (GestBase & { k: 'pan' | 'tap' })
  | (GestBase & { k: 'drag'; h: Hit; last: Pt; snapped: boolean })
  | { k: 'pinch'; d: number; m: Pt };
const ptrs = new Map<number, Pt>();
let gest: Gest | null = null,
  space = false,
  overCv = false;
cv.addEventListener('pointerenter', () => {
  overCv = true;
});
const sxy = (e: MouseEvent): Pt => {
  const r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
function snapPt(p: Pt): Pt {
  const v = needView();
  let best: Pt | null = null,
    bd = 12 / view.z;
  for (const r of v.runs)
    for (const q of [r.pts[0], r.pts.at(-1) as Pt]) {
      const d = dist(p, q);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
  return best ? [...best] : p;
}
function hit(sx: number, sy: number): Hit | null {
  const v = needView(),
    p = toImg(sx, sy),
    t = 14 / view.z;
  if (v.start && dist(p, v.start) < t * 1.3) return { k: 'start' };
  if (v.cal) {
    if (dist(p, v.cal.a) < t) return { k: 'cal', e: 'a' };
    if (dist(p, v.cal.b) < t) return { k: 'cal', e: 'b' };
  }
  const sr = v.runs.find((r) => r.id === sel);
  if (sr)
    for (let i = 0; i < sr.pts.length; i++)
      if (dist(p, sr.pts[i]) < t) return { k: 'vtx', r: sr.id, i };
  for (let ri = v.runs.length - 1; ri >= 0; ri--) {
    const r = v.runs[ri];
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1],
        b = r.pts[i],
        L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      let tt = L2 ? ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2 : 0;
      tt = Math.max(0, Math.min(1, tt));
      if (dist(p, [a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt]) < t * 0.8)
        return { k: 'run', r: r.id };
    }
  }
  return null;
}
cv.addEventListener('pointerdown', (e) => {
  if (!V()) return;
  cv.setPointerCapture(e.pointerId);
  const [x, y] = sxy(e);
  ptrs.set(e.pointerId, [x, y]);
  if (ptrs.size === 2) {
    if (gest?.k === 'drag' && gest.snapped) commit();
    const [a, b] = [...ptrs.values()] as [Pt, Pt];
    gest = { k: 'pinch', d: dist(a, b), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    return;
  }
  const base: GestBase = { sx: x, sy: y, ox: view.ox, oy: view.oy, moved: false };
  if (e.button === 1 || tool === 'pan' || space) {
    gest = { k: 'pan', ...base };
    return;
  }
  if (tool === 'select') {
    const h = hit(x, y);
    if (h) {
      if ('r' in h) sel = h.r;
      gest = { k: 'drag', h, ...base, last: toImg(x, y), snapped: false };
      render();
    } else {
      if (sel) {
        sel = null;
        render();
      }
      gest = { k: 'pan', ...base };
    }
    return;
  }
  gest = { k: 'tap', ...base };
});
cv.addEventListener('pointermove', (e) => {
  const [x, y] = sxy(e);
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [x, y]);
  hover = V() ? toImg(x, y) : null;
  if (hover && drawing) hover = snapPt(hover);
  if (!gest) {
    if (drawing || calDraft) draw();
    return;
  }
  if (gest.k === 'pinch') {
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()] as [Pt, Pt],
        d = dist(a, b),
        m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      view.ox += m[0] - gest.m[0];
      view.oy += m[1] - gest.m[1];
      zoomAt(d / gest.d, m[0], m[1]);
      gest.d = d;
      gest.m = m;
    }
    return;
  }
  if (Math.hypot(x - gest.sx, y - gest.sy) > 6) gest.moved = true;
  if (gest.k === 'tap' && gest.moved) gest.k = 'pan';
  if (gest.k === 'pan') {
    view.ox = gest.ox + x - gest.sx;
    view.oy = gest.oy + y - gest.sy;
    draw();
    return;
  }
  if (gest.k === 'drag' && gest.moved) {
    if (!gest.snapped) {
      snap();
      gest.snapped = true;
    }
    const v = needView(),
      p = toImg(x, y),
      dx = p[0] - gest.last[0],
      dy = p[1] - gest.last[1];
    gest.last = p;
    const h = gest.h;
    if (h.k === 'start') v.start = p;
    else if (h.k === 'cal') {
      if (v.cal && dist(p, h.e === 'a' ? v.cal.b : v.cal.a) >= 1) v.cal[h.e] = p;
    } else {
      const r = v.runs.find((q) => q.id === h.r);
      if (r) {
        if (h.k === 'vtx') r.pts[h.i] = p;
        else r.pts = r.pts.map((q): Pt => [q[0] + dx, q[1] + dy]);
      }
    }
    C = null;
    draw();
  }
});
function endPtr(e: PointerEvent): void {
  ptrs.delete(e.pointerId);
  if (!gest) return;
  if (gest.k === 'pinch') {
    if (ptrs.size === 0) gest = null;
    return;
  }
  if (gest.k === 'tap' && !gest.moved) tap(toImg(gest.sx, gest.sy));
  if (gest.k === 'drag' && gest.snapped) commit();
  gest = null;
}
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', (e) => {
  ptrs.delete(e.pointerId);
  gest = null;
});
cv.addEventListener('pointerleave', () => {
  overCv = false;
  hover = null;
  draw();
});
cv.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const [x, y] = sxy(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), x, y);
  },
  { passive: false },
);
function tap(p0: Pt): void {
  const v = needView();
  let p = p0;
  if (tool === 'run') {
    p = snapPt(p);
    if (!drawing) {
      drawing = [p];
      sel = null;
    } else if (dist(p, drawing.at(-1) as Pt) * view.z < 10) finishRun();
    else drawing.push(p);
    floatBar();
    draw();
  } else if (tool === 'cal') {
    if (!calDraft) {
      calDraft = p;
      floatBar();
      draw();
    } else {
      const a = calDraft;
      calDraft = null;
      if (dist(a, p) * view.z < 8 || dist(a, p) < 1) {
        if (dist(a, p) >= 1e-9 && dist(a, p) < 1)
          flash('Scale ends must be at least 1 photo pixel apart');
        floatBar();
        draw();
        return;
      }
      const end = p;
      mutate(() => {
        v.cal = { a, b: end, ft: v.cal?.ft || 10 };
      });
      setTool('select');
      tab = 'plan';
      render();
      setTimeout(() => {
        const el = $opt<HTMLInputElement>('#calFt');
        if (el) {
          el.focus();
          el.select();
        }
      }, 30);
    }
  } else if (tool === 'start') {
    const at = p;
    mutate(() => {
      v.start = at;
    });
    setTool('select');
  }
}
function finishRun(): void {
  const pts = drawing;
  drawing = null;
  if (pts && pts.length >= 2) {
    const v = needView(),
      id = uid();
    mutate(() => {
      v.runs.push({
        id,
        name: 'Run ' + (v.runs.length + 1),
        kind: 'roof',
        pts,
        rev: false,
        ovr: null,
      });
    });
    sel = id;
    render();
  }
  floatBar();
  draw();
}
function cancelDraw(): void {
  drawing = null;
  calDraft = null;
  floatBar();
  draw();
}
function setTool(t: Tool): void {
  if (t !== 'run' && drawing) finishRun();
  if (t !== 'cal') calDraft = null;
  tool = t;
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => {
    b.classList.toggle('on', b.dataset.tool === t);
    b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  });
  cv.style.cursor = t === 'pan' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
  floatBar();
  draw();
}
const isTool = (x: string | undefined): x is Tool =>
  x === 'select' || x === 'run' || x === 'cal' || x === 'start' || x === 'pan';
document.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => {
  b.onclick = () => {
    const t = b.dataset.tool;
    if (isTool(t)) setTool(t);
  };
});
$('#zin').onclick = () => {
  const r = cv.getBoundingClientRect();
  zoomAt(1.25, r.width / 2, r.height / 2);
};
$('#zout').onclick = () => {
  const r = cv.getBoundingClientRect();
  zoomAt(0.8, r.width / 2, r.height / 2);
};
$('#zfit').onclick = () => {
  fit();
  draw();
};
$('#undo').onclick = undo;
$('#redo').onclick = redo;

function floatBar(): void {
  const v = V();
  let h = '';
  if (!v) {
    $('#float').innerHTML = '';
    return;
  }
  if (drawing)
    h = `<span class="hint">Tap along the edge. Tap the last point again, or press Enter, to finish. ${drawing.length} point${drawing.length > 1 ? 's' : ''}.</span><button class="pri" id="fFinish">Finish run</button><button id="fCancel">Cancel</button>`;
  else if (tool === 'run')
    h = `<span class="hint">Tap the start of an edge to light, then each corner along it. Ends snap to other runs.</span>`;
  else if (tool === 'cal')
    h = `<span class="hint">${calDraft ? 'Now tap the other end.' : 'Tap both ends of something you know the length of, like a garage door or a fence panel.'}</span>${calDraft ? '<button id="fCancel">Cancel</button>' : ''}`;
  else if (tool === 'start')
    h = `<span class="hint">Tap where the controller and power supply will sit, usually by an outlet.</span>`;
  else if (!v.runs.length)
    h = `<span class="hint">Choose Draw run, then trace a roofline or window.</span>`;
  $('#float').innerHTML = h;
  $opt('#fFinish')?.addEventListener('click', finishRun);
  $opt('#fCancel')?.addEventListener('click', cancelDraw);
}
const KEY_TOOLS: Record<string, Tool> = { v: 'select', r: 'run', k: 'cal', s: 'start', h: 'pan' };
document.addEventListener('keydown', (e) => {
  const target = e.target as Element;
  if (target.matches('input,select,textarea')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const keyTool = Object.hasOwn(KEY_TOOLS, k) ? KEY_TOOLS[k] : undefined;
  if (k === 'enter' && drawing) {
    e.preventDefault();
    finishRun();
  } else if (k === 'escape') cancelDraw();
  else if ((k === 'delete' || k === 'backspace') && sel) {
    e.preventDefault();
    delRun(sel);
  } else if (k === ' ' && overCv && !target.closest('button,a,[role=tab]')) {
    space = true;
    e.preventDefault();
  } else if (keyTool) setTool(keyTool);
  else if (k === 'f') {
    fit();
    draw();
  } else if (k === 'o' && V()) {
    mutate(() => {
      optimize(needView());
    });
  }
});
document.addEventListener('keyup', (e) => {
  if (e.key === ' ') space = false;
});

/* ---------- actions ---------- */
function delRun(id: string): void {
  const v = needView();
  mutate(() => {
    v.runs = v.runs.filter((r) => r.id !== id);
  });
  if (sel === id) sel = null;
  render();
}

/* ---------- Claude suggestion ---------- */
let sample: HostSampler | null = null;
async function suggest(): Promise<void> {
  const v = V(),
    p0 = P;
  const smp = sample;
  const img = v ? imgs[v.id] : undefined;
  if (!smp || !v || !img) return;
  const btn = $opt<HTMLButtonElement>('#aiBtn');
  try {
    if (!btn) throw new Error('The suggest button is missing');
    btn.disabled = true;
    btn.textContent = 'Looking at the photo…';
    const m = Math.min(1, 1024 / Math.max(v.w, v.h));
    const c = document.createElement('canvas');
    c.width = Math.round(v.w * m);
    c.height = Math.round(v.h * m);
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    if (!b) throw new Error('The photo could not be prepared');
    const prompt = `You are helping plan holiday or permanent LED lighting on a house. Look at the photo and trace the edges where light strands are usually mounted: rooflines and gables along the fascia, eaves and gutters, window and door outlines, porch columns, railings and walkway edges. Each run must be one continuous line a strand can follow, with 2 to 12 points at its corners, in order along the edge. Ignore anything that is not part of the building or its yard edges. Give coordinates as fractions of the image width (x) and height (y), from 0 to 1, origin top-left. Answer only with JSON of this shape: {"runs":[{"name":"Main roofline","kind":"roof","points":[[0.1,0.4],[0.5,0.2]]}]} where kind is one of roof, eave, window, door, column, rail, walk, tree, other. At most 14 runs.`;
    let data: unknown;
    try {
      data = await smp.json(prompt, { images: [b], modelTier: 'complex' });
    } catch (e) {
      if (e && errCode(e)) throw e;
      const t = await smp(prompt, { images: [b], modelTier: 'complex' });
      const open = t.text.indexOf('{');
      const close = t.text.lastIndexOf('}');
      data = JSON.parse(
        open >= 0 && close > open ? t.text.slice(open, close + 1) : '{}',
      ) as unknown;
    }
    const rawRuns: unknown[] =
      isObj(data) && Array.isArray(data.runs) ? (data.runs as unknown[]) : [];
    const runs = rawRuns
      .map((r) => {
        const o: Loose = isObj(r) ? r : {};
        const points: unknown[] = Array.isArray(o.points) ? (o.points as unknown[]) : [];
        return {
          name: toText(o.name || 'Suggested run').slice(0, 40),
          kind: isKind(o.kind) ? o.kind : 'other',
          pts: points
            .map(normPt)
            .filter((p): p is Pt => !!p)
            .map((p): Pt => [
              Math.max(0, Math.min(1, p[0])) * v.w,
              Math.max(0, Math.min(1, p[1])) * v.h,
            ]),
        };
      })
      .filter((r) => r.pts.length >= 2 && plen(r.pts) > 0)
      .slice(0, 14);
    if (P !== p0 || !P || !P.views.includes(v)) {
      flash('The photo changed while Claude was looking, so the suggestions were dropped');
      return;
    }
    if (!runs.length) {
      flash('Claude did not find edges to trace in this photo');
      return;
    }
    mutate(() => {
      for (const r of runs)
        v.runs.push({ id: uid(), name: r.name, kind: r.kind, pts: r.pts, rev: false, ovr: null });
    });
    flash(
      `Added ${runs.length} suggested runs. Drag points to fit, delete extras, then find the best order.`,
    );
  } catch (e) {
    const code = errCode(e);
    if (code === 'not_granted') {
      sample = null;
      flash('Claude suggestions are turned off for this page');
    } else if (code === 'rate_limited') flash('Too many requests just now. Try again in a minute.');
    else flash('Suggestion failed: ' + (errMessage(e) || 'unknown error'));
  } finally {
    render();
  }
}

/* ---------- panel ---------- */
const isTab = (x: string | undefined): x is Tab =>
  x === 'plan' || x === 'power' || x === 'wled' || x === 'gear';
document.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
  b.onclick = () => {
    const t = b.dataset.tab;
    if (isTab(t)) tab = t;
    render();
  };
});
let panelPtr = false,
  panelPending = false;
let committedId: string | null = null,
  armedView: string | null = null,
  armTimer: ReturnType<typeof setTimeout> | undefined;
function renderSoon(): void {
  if (panelPtr) panelPending = true;
  else setTimeout(render, 0);
}
function render(): void {
  if (!P) return;
  C = compute(P);
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === tab);
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  });
  const act = document.activeElement as HTMLInputElement | null,
    aid = act?.id,
    wasCommit = !!committedId && committedId !== aid;
  let ss: number | null | undefined = null,
    se: number | null | undefined = null,
    sd: 'forward' | 'backward' | 'none' | null | undefined = null;
  try {
    if (!act) throw new Error('nothing has focus');
    ss = act.selectionStart;
    se = act.selectionEnd;
    sd = act.selectionDirection;
  } catch {
    /* nothing focused, or a control without a text selection: there is no caret to restore */
  }
  const typed =
      act &&
      aid !== committedId &&
      act.matches('#panel input:not([type=checkbox]):not([type=file])') &&
      act.value !== act.defaultValue
        ? act.value
        : null,
    oldDef = typed != null && act ? act.defaultValue : null;
  committedId = null;
  const panels: Record<Tab, () => string> = {
    plan: panelPlan,
    power: panelPower,
    wled: panelWled,
    gear: panelGear,
  };
  $('#panel').innerHTML = panels[tab]();
  if (aid) {
    const el = document.getElementById(aid) as HTMLInputElement | null;
    if (el && el !== act) {
      if (typed != null && el.tagName === 'INPUT' && el.value === oldDef) el.value = typed;
      el.focus();
      try {
        if (typed == null && wasCommit && el.tagName === 'INPUT') el.select();
        else if (ss != null) el.setSelectionRange(ss, se ?? ss, sd || 'none');
      } catch {
        /* the new control cannot hold a selection (for example a number field): leave the caret */
      }
    }
  }
  const p = P;
  $('#views').innerHTML = p.views
    .map(
      (v) =>
        `<button role="tab" data-view="${esc(v.id)}" class="${v.id === cur ? 'on' : ''}" aria-selected="${v.id === cur}">${esc(v.name)}</button>`,
    )
    .join('');
  $('#sampleNote').hidden = !p.sample;
  $<HTMLButtonElement>('#undo').disabled = !hist.length;
  $<HTMLButtonElement>('#redo').disabled = !fut.length;
  floatBar();
  draw();
}
$('#views').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLElement>('[data-view]');
  if (!b) return;
  cur = b.dataset.view ?? null;
  sel = null;
  drawing = null;
  calDraft = null;
  view.fitted = null;
  const v = V();
  if (v) void loadImage(v);
  fit();
  render();
});

function panelPlan(): string {
  const v = V();
  if (!v)
    return `<div class="card"><h3>Start with a photo</h3><p class="mute">Take a photo of each side of the house you want to light. Shoot straight on from across the street so edges are not foreshortened.</p></div>`;
  const p = proj(),
    VV = calc().views[v.id],
    k = VV.k,
    first = p.views[0]?.id === v.id;
  const lit = VV.runs.reduce((a, r) => a + (r.ft || 0), 0),
    jump = VV.jumps.reduce((a, j) => a + (j.ft || 0), 0);
  const rows = VV.runs
    .map((row, i) => {
      const r = row.r,
        col = KINDS[r.kind]?.[1];
      const comp = k ? plen(r.pts) / k : null;
      return `<div class="run${r.id === sel ? ' sel' : ''}" data-run="${esc(r.id)}">
      <div class="badge" style="background:${col}">${i + 1}</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <div class="grid2"><input id="n-${esc(r.id)}" data-f="name" value="${esc(r.name)}" aria-label="Run name">
        <select id="k-${esc(r.id)}" data-f="kind" aria-label="What it is">${Object.entries(KINDS)
          .map(
            ([key, [lab]]) =>
              `<option value="${key}"${key === r.kind ? ' selected' : ''}>${lab}</option>`,
          )
          .join('')}</select></div>
        <div class="row"><label for="o-${esc(r.id)}">Length ft</label><input id="o-${esc(r.id)}" data-f="ovr" type="number" inputmode="decimal" min="0" step="0.5" style="width:110px" value="${pos(r.ovr) ? r.ovr : ''}" placeholder="${comp ? fmt(comp, 1) : 'measure'}">
        <span class="meta">${row.ft != null ? (p.settings.mode === 'pixel' ? fmt(row.leds) + ' LEDs · ' + fmt(row.start) + '–' + fmt((row.stop as number) - 1) : fmt(row.strands) + ' strands') : 'Set scale or type a length'}</span></div>
        <div class="btns"><button id="u-${esc(r.id)}" data-a="up" aria-label="Move earlier">↑</button><button id="d-${esc(r.id)}" data-a="down" aria-label="Move later">↓</button><button id="f-${esc(r.id)}" data-a="flip">Flip direction</button><button data-a="del" aria-label="Delete run">Delete</button></div>
      </div></div>`;
    })
    .join('');
  return `<div class="card">
    <div class="row"><input id="vName" value="${esc(v.name)}" aria-label="Photo name" style="flex:1"><button id="vDel"${armedView === v.id ? ' style="color:var(--red)"' : ''}>${armedView === v.id ? 'Tap again to remove' : 'Remove photo'}</button></div>
    <div class="grid2">
      <div class="field"><span>Scale reference</span>${v.cal ? `<div class="row"><input id="calFt" type="number" min="0.1" step="0.1" inputmode="decimal" value="${esc(v.cal.ft)}" style="width:96px" aria-label="Reference length in feet"><span class="small mute">ft</span></div>` : `<button id="calBtn">Set scale</button>`}</div>
      <div class="field"><span>${first || v.newCtrl ? 'Controller' : 'Chain enters here'}</span><button id="startBtn">${v.start ? 'Move it' : 'Place it'}</button></div>
    </div>
    ${first ? '' : `<label class="check"><input type="checkbox" id="newCtrl"${v.newCtrl ? ' checked' : ''}> This photo gets its own controller</label>${v.newCtrl ? '' : `<div class="row"><label for="linkFt">Cable from the previous photo's last run, ft</label><input id="linkFt" type="number" inputmode="decimal" min="0" step="1" style="width:100px" value="${pos(v.linkFt) ? v.linkFt : ''}" placeholder="measure"></div>`}`}
    <div class="small mute">${k ? `${fmt(k, 1)} px per ft. Only accurate in the plane of the reference; type real lengths for sloped or angled edges.` : '<span class="warn">No scale yet.</span> Lengths, LED counts and power stay blank until you set one or type lengths.'}</div>
  </div>
  <div class="card">
    <div class="row" style="justify-content:space-between"><h3>Runs in wiring order</h3><span class="small mute">${fmt(lit, 0)} ft lit · ${fmt(jump, 0)} ft jumper</span></div>
    <div class="row"><button class="pri" id="optBtn"${v.runs.length ? '' : ' disabled'}>Find best order</button>${sample && imgs[v.id] ? `<button id="aiBtn">Suggest runs with Claude</button>` : ''}</div>
    <div class="small mute">Best order picks the sequence and direction of every run that keeps unlit jumper wire shortest from the ${first || v.newCtrl ? 'controller' : 'entry point'}${v.start ? '' : ' (place it for a better result)'}.</div>
    ${rows || `<p class="mute">No runs yet. Choose Draw run and tap along an edge.</p>`}
  </div>`;
}
function panelPower(): string {
  const p = proj(),
    s = p.settings,
    px = s.mode === 'pixel',
    CC = calc();
  if (!p.views.length)
    return `<div class="card"><p class="mute">Add a photo and trace runs to see the power plan.</p></div>`;
  const cards = CC.ctrls
    .map((c, i) => {
      if (px && isPixel(c)) {
        const pct = c.psu ? Math.min(100, (c.amps / (c.psu.a * c.psu.n)) * 100) : 0;
        return `<div class="card"><h3>Controller ${i + 1}</h3><div class="small mute">${esc(c.views.join(', '))}</div>
      <div class="big"><div><b>${fmt(c.leds)}</b><span>LEDs</span></div><div><b>${fmt(c.amps, 1)} A</b><span>at ${s.bright}% · ${fmt(c.watts, 0)} W</span></div><div><b>${c.psu ? (c.psu.n > 1 ? c.psu.n + ' × ' : '') + c.psu.a + ' A' : '–'}</b><span>${s.volts} V supply</span></div><div><b>${fmt(c.feeds)}</b><span>power feeds</span></div></div>
      <div class="meter" role="img" aria-label="Load ${fmt(pct, 0)} percent of supply"><i style="width:${pct}%"></i></div>
      <ul class="notes">
        ${c.psu ? (c.abl > 65000 && c.outs.length < 2 ? `<li class="warn">Full white would draw ${fmt(c.ampsMax, 1)} A. That is more than WLED's 65,000 mA current limiter can manage on one controller: split this chain across more outputs or controllers.</li>` : c.outs.length > 1 ? `<li>Full white would draw ${fmt(c.ampsMax, 1)} A across ${c.outs.length} outputs. Use WLED's per-output limiter with the values on the WLED tab, which share about ${fmt(c.abl)} mA of supply by LED count${c.ablCapped ? ' (outputs over 65,000 mA are capped there)' : ''}.</li>` : `<li>Full white would draw ${fmt(c.ampsMax, 1)} A. Set WLED's current limiter to about <b>${fmt(c.abl)} mA</b> so it can never exceed the supply.</li>`) : '<li>No measured runs on this controller yet.</li>'}
        <li>Feed power at the chain start and at each yellow marker, every ${s.inject} ft of lit length${c.feeds > 1 ? ', with a fuse on each feed' : ''}.</li>
        ${c.flagged ? `<li class="bad">${c.flagged} data jump${c.flagged > 1 ? 's are' : ' is'} longer than ${s.jumpMax} ft (red on the photo). ${s.nullPx ? 'A null pixel is reserved before each one in the WLED numbering.' : 'Add a null pixel or a signal booster there.'}</li>` : ''}
        ${c.unknown ? `<li class="warn">${c.unknown} run${c.unknown > 1 ? 's have' : ' has'} no length yet and ${c.unknown > 1 ? 'are' : 'is'} not counted.</li>` : ''}${c.unknownJumps ? `<li class="warn">${c.unknownJumps} jumper${c.unknownJumps > 1 ? 's are' : ' is'} on a photo with no scale, so ${c.unknownJumps > 1 ? 'they are' : 'it is'} not measured or checked.</li>` : ''}${c.unknownLinks ? `<li class="warn">Cable between photos is not entered for ${c.unknownLinks} photo${c.unknownLinks > 1 ? 's' : ''}; add it on the Plan tab.</li>` : ''}
      </ul></div>`;
      }
      const watts = c.watts ?? 0;
      return `<div class="card"><h3>Feed group ${i + 1}</h3><div class="small mute">${esc(c.views.join(', '))}</div>
      <div class="big"><div><b>${fmt(c.strands)}</b><span>strands</span></div><div><b>${fmt(watts, 0)} W</b><span>${fmt(watts / 120, 1)} A at 120 V</span></div><div><b>${fmt(c.feeds)}</b><span>cords from outlets</span></div><div><b>${fmt(c.circuits)}</b><span>15 A circuits</span></div></div>
      <ul class="notes"><li>Plug markers show where a new cord must feed in: no more than ${s.maxChain} strands end to end.</li><li>Circuits are sized at 80% of 15 A (1,440 W).</li>${c.unknown ? `<li class="warn">${c.unknown} run${c.unknown > 1 ? 's have' : ' has'} no length yet.</li>` : ''}</ul></div>`;
    })
    .join('');
  const lit = CC.ctrls.reduce((a, c) => a + c.lit, 0),
    jump = CC.ctrls.reduce((a, c) => a + c.jump, 0),
    feeds = CC.ctrls.reduce((a, c) => a + c.feeds, 0);
  const measured = Object.values(CC.views).reduce(
    (a, vv) => a + vv.runs.filter((r) => r.ft != null).length,
    0,
  );
  const parts: [string, string][] = px
    ? [
        ['Lit length', fmt(lit, 0) + ' ft'],
        ['Pixels', fmt(CC.ctrls.reduce((a, c) => a + c.leds, 0))],
        [
          'Reels or strings (' + s.reel + ' ft each)',
          fmt(Math.ceil(lit / Math.max(0.1, s.reel)) + (measured > 1 ? 1 : 0)),
        ],
        [
          'Jumper cable, 3-wire, +' + s.slack + '% slack',
          fmt(jump * (1 + s.slack / 100), 0) + ' ft',
        ],
        ['Power feeds and fuses', fmt(feeds)],
        [
          'Supplies',
          CC.ctrls
            .filter(isPixel)
            .filter((c) => c.psu)
            .map((c) => {
              const u = c.psu as { n: number; a: number };
              return (u.n > 1 ? u.n + ' × ' : '') + s.volts + ' V ' + u.a + ' A';
            })
            .join(', ') || '–',
        ],
        ['Controllers (ESP32 with level shifter)', fmt(CC.ctrls.filter((c) => c.leds).length)],
      ]
    : [
        ['Lit length', fmt(lit, 0) + ' ft'],
        ['Strands (' + s.strandFt + ' ft each)', fmt(CC.ctrls.reduce((a, c) => a + c.strands, 0))],
        [
          'Extension cord between runs, +' + s.slack + '% slack',
          fmt(jump * (1 + s.slack / 100), 0) + ' ft',
        ],
        ['Cords from outlets', fmt(feeds)],
        [
          'Total draw',
          fmt(
            CC.ctrls.reduce((a, c) => a + (c.watts ?? 0), 0),
            0,
          ) + ' W',
        ],
      ];
  return (
    cards +
    `<div class="card"><h3>Shopping list</h3><table class="stack"><tbody>${parts.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="n">${esc(b)}</td></tr>`).join('')}</tbody></table>
  <div class="small mute">Reel count adds one spare when lengths are cut across several runs. Lengths come from your scale, so measure the longest runs with a tape before buying.</div></div>`
  );
}
function panelWled(): string {
  const p = proj(),
    s = p.settings,
    bd = BOARDS[s.board] || BOARDS.esp32,
    ma = Math.min(MAX_LEDMA, Math.max(1, Math.round(s.ma))),
    CC = calc();
  if (s.mode !== 'pixel')
    return `<div class="card"><h3>WLED needs smart pixels</h3><p class="mute">Switch the light type to smart pixels on the Lights tab to get LED numbering and segments.</p></div>`;
  if (!CC.ctrls.length)
    return `<div class="card"><p class="mute">Add a photo and trace runs first.</p></div>`;
  const why: Record<string, string> = {
    other: 'starts on another photo, so measure that data line yourself',
    noctrl: 'has no measured data line because the controller is not placed',
    noscale: 'has no measured data line because this photo has no scale',
  };
  const head = `<div class="small mute">Built for WLED 16.0.1 on ${esc(bd.name)}. Change the board and limits on the Lights tab.</div>`;
  return (
    head +
    CC.ctrls
      .map((c, i) => {
        if (!isPixel(c)) return '';
        if (!c.leds)
          return `<div class="card"><h3>Controller ${i + 1}</h3><p class="mute">No measured runs on this controller yet, so there is nothing to send. Don't apply any settings to it from here.</p></div>`;
        const json = segJson(c, s),
          multi = c.outs.length > 1,
          probs: string[] = [],
          warns: string[] = [];
        if (c.unknown)
          probs.push(
            c.unknown +
              ' run' +
              (c.unknown > 1 ? 's have' : ' has') +
              ' no length, so later segments are numbered too low',
          );
        if (c.unknownLinks)
          (s.nullPx ? probs : warns).push(
            s.nullPx
              ? 'cable between photos is missing, so long-jump null pixels may be missing'
              : 'cable between photos is missing, so a long data jump there is not checked',
          );
        if (c.overSeg)
          probs.push(
            `${c.segs.length} segments is more than the ${c.segLimit} this build allows; merge small runs`,
          );
        if (c.overBoard)
          probs.push(
            `${c.outs.length} outputs is more than an ${esc(bd.name)} can drive (${bd.dig}); add a controller`,
          );
        if (c.overPerOut)
          probs.push(
            `an output has more than ${fmt(MAX_PER_OUT)} LEDs, WLED's per-output maximum; split that run`,
          );
        if (c.overMem)
          probs.push(
            c.mem.fail >= 0
              ? `WLED's boot memory check (peaking at about ${fmt(c.mem.bootKB, 1)} KB against ${bd.mem + 1} KB) would disable output ${c.mem.fail + 1} and the outputs after it; use fewer LEDs or another controller`
              : `LED buffers need about ${fmt(c.mem.uiKB, 0)} KB but WLED allows ${bd.mem} KB on this board, so it will refuse the LED settings; use fewer LEDs or another controller`,
          );
        if (c.overMax)
          probs.push(`${fmt(c.idx)} LEDs is more than WLED renders on this board (${fmt(bd.max)})`);
        if (c.tooManyOuts && !c.overBoard)
          warns.push(
            `${c.outs.length} outputs is more than the ${s.maxOutputs} you planned per controller; frame rate drops as outputs and LEDs add up`,
          );
        if (c.i2s && !c.overBoard)
          warns.push(
            `${c.outs.length === bd.rmt + 1 ? 'output ' + (bd.rmt + 1) : 'outputs ' + (bd.rmt + 1) + ' to ' + c.outs.length} use${c.outs.length === bd.rmt + 1 ? 's' : ''} the I2S driver. WLED's LED preferences switch to it automatically; check it under Advanced settings. All I2S outputs must be the same LED type; their shared DMA buffer (about ${fmt(c.mem.dmaKB, 1)} KB) is included in the memory figure`,
          );
        if (!c.overMem && c.memPct > 80)
          warns.push(
            `LED memory is at about ${fmt(c.memPct, 0)}% of what WLED allows on this board`,
          );
        if (c.ablCapped)
          warns.push(
            `WLED's current limiter tops out at 65,000 mA, so ${multi ? 'outputs with a larger share are' : 'this output is'} capped there and will dim before the supply's limit`,
          );
        if (c.capped)
          warns.push(
            `${c.capped} run${c.capped > 1 ? 's are' : ' is'} over 10,000 ft by the photo's scale and ${c.capped > 1 ? 'were' : 'was'} capped; check the scale reference`,
          );
        if (c.bigRuns.length)
          warns.push(
            `${c.bigRuns.map(esc).join(', ')} alone ${c.bigRuns.length > 1 ? 'have' : 'has'} more than ${fmt(s.ledsPerPin)} LEDs, so ${c.bigRuns.length > 1 ? 'they get' : 'it gets'} an oversized output`,
          );
        if (s.ma > MAX_LEDMA)
          warns.push(
            `your pixels draw more than ${MAX_LEDMA} mA each, the most WLED accepts (255 switches WLED to a 12 mA WS2815 estimate). Enter ${MAX_LEDMA}; the limiter will then under-count, so size the supply from the Power tab`,
          );
        if (multi && c.outs.some((o) => o.lowMa))
          warns.push(
            `WLED's per-output limit can't go below ${MIN_OUT_MA} mA, so small outputs are raised to ${MIN_OUT_MA}; the outputs together may then allow slightly more than the supply share`,
          );
        const odd = c.outs.filter((o) => !o.first && !o.dataKnown);
        for (const o of odd)
          warns.push(
            `output ${c.outs.indexOf(o) + 1} ${why[o.why] || 'has no measured data line'}`,
          );
        return `<div class="card"><h3>Controller ${i + 1}</h3>
    ${probs.length ? `<div class="bad">Not ready: ${probs.join('; ')}. Fix that before sending.</div>` : ''}
    ${warns.length ? `<ul class="notes warn">${warns.map((w) => `<li>${w}</li>`).join('')}</ul>` : ''}
    <div class="small mute">LED preferences: ${multi ? `turn on <b style="color:#e3eaff">Use per-output limiter</b> and enter each output below.` : `set <b style="color:#e3eaff">Maximum PSU current</b> to ${fmt(Math.max(MIN_OUT_MA, Math.min(65000, c.abl)))} mA.`} Leave custom bus start indices off so outputs number one after another. LED memory about ${fmt(c.mem.uiKB, 1)} of ${bd.mem} KB on the settings page; WLED's boot check peaks at ${fmt(c.mem.bootKB, 1)} of ${bd.mem + 1} KB.</div>
    <div class="scroll"><table style="min-width:520px"><thead><tr><th>Output</th><th class="n">Start</th><th class="n">Length</th><th class="n">Skip</th><th class="n">mA per LED</th>${multi ? '<th class="n">Max mA</th>' : ''}<th>Data line from controller</th></tr></thead><tbody>
    ${c.outs.map((o, j) => `<tr><td>${j + 1}</td><td class="n">${o.start}</td><td class="n">${o.len}</td><td class="n">${o.skip}</td><td class="n">${ma}</td>${multi ? `<td class="n">${fmt(o.maxpwr)}</td>` : ''}<td>${o.first ? 'Chain start' : o.dataKnown ? fmt(o.dataFt, 0) + ' ft' : 'Not measured'}</td></tr>`).join('')}</tbody></table></div>
    <div class="small mute">Total LED count ${fmt(c.idx)}${c.nulls ? `, including ${c.nulls} null pixel${c.nulls > 1 ? 's' : ''} mid-chain` : ''}. ${c.skips ? `Skip 1 means WLED blanks one sacrificial pixel at the start of that output; put a spare pixel there and it is not counted in the numbering.` : ''}</div>
    <div class="scroll"><table><thead><tr><th>#</th><th>Segment</th><th class="n">Out</th><th class="n">Start</th><th class="n">Stop</th><th class="n">LEDs</th></tr></thead><tbody>
    ${c.segs.map((g, j) => `<tr><td>${j}</td><td>${esc(g.n)}</td><td class="n">${c.outs.findIndex((o) => g.start >= o.start && g.start < o.start + o.len) + 1}</td><td class="n">${g.start}</td><td class="n">${g.stop}</td><td class="n">${g.stop - g.start}</td></tr>`).join('')}</tbody></table></div>
    <div class="row" style="justify-content:space-between"><span class="small mute">JSON for /json/state (stop is exclusive)</span><button id="copy-${i}" data-copy="${i}">Copy JSON</button></div>
    <pre><code>${esc(json)}</code></pre>
    </div>`;
      })
      .join('') +
    `<div class="card"><ul class="notes">
      <li>Send the JSON with <code>curl -X POST http://WLED-IP/json/state -H "Content-Type: application/json" -d @segments.json</code>, save it as a preset, then set <b>Apply preset N at boot</b> in LED preferences. WLED rebuilds segments at every boot, so without a boot preset the named segments are lost on restart.</li>
      <li>With <i>Make a segment for each output</i> on, WLED builds one segment per output at boot and after some LED settings saves; with it off, boot gives one full-length segment. Either way the boot preset brings these segments back.</li>
      <li>The JSON clears unused segment ids up to ${Math.min(s.maxSeg, bd.seg) - 1} (stop 0) so old segments don't linger.</li>
      <li>Segment limits: ESP8266 16; ESP32-S2 32 even with PSRAM; ESP32 and ESP32-S3 32, or 64 on a PSRAM firmware build (the build matters, not the chip). Check <code>/json/info</code> under <code>leds.maxseg</code>.</li>
      <li>Outputs split at run boundaries once an output would pass ${fmt(s.ledsPerPin)} LEDs (WLED's hard limit is ${fmt(MAX_PER_OUT)} per output). Segment order follows the wiring order on the Plan tab.</li></ul></div>`
  );
}
function panelGear(): string {
  const p = proj(),
    s = p.settings,
    px = s.mode === 'pixel';
  const num = (id: string, lab: string, val: number, step = 1, min = 0) =>
    `<label class="field"><span>${lab}</span><input id="${id}" data-s="${id}" type="number" inputmode="decimal" step="${step}" min="${min}" value="${esc(val)}"></label>`;
  return `<div class="card"><h3>Light type</h3>
    <div class="row"><button id="mode-pixel" data-mode="pixel" class="${px ? 'on' : ''}">Smart pixels (WLED)</button><button id="mode-string" data-mode="string" class="${px ? '' : 'on'}">Plain light strings</button></div>
    ${
      px
        ? `<label class="field"><span>Preset</span><select id="preset">${Object.entries(PRESETS)
            .map(
              ([k2, pr]) =>
                `<option value="${k2}"${k2 === s.preset ? ' selected' : ''}>${esc(pr.name)}</option>`,
            )
            .join(
              '',
            )}<option value="custom"${s.preset === 'custom' ? ' selected' : ''}>Custom</option></select></label>
    <div class="grid2">
      <label class="field"><span>Voltage</span><select data-s="volts" id="volts">${[5, 12, 24].map((x) => `<option value="${x}"${x === s.volts ? ' selected' : ''}>${x} V</option>`).join('')}</select></label>
      <label class="field"><span>Density unit</span><select data-s="unit" id="unit">${[
        ['spacing_in', 'Inches between pixels'],
        ['per_m', 'Pixels per metre'],
        ['per_ft', 'Pixels per foot'],
      ]
        .map(([a, b]) => `<option value="${a}"${a === s.unit ? ' selected' : ''}>${b}</option>`)
        .join('')}</select></label>
      ${num('dens', 'Density', s.dens, 0.1, 0.1)}${num('ma', 'mA per pixel, full white', s.ma, 1, 1)}
      ${num('bright', 'Brightness for sizing %', s.bright, 5, 5)}${num('headroom', 'Supply headroom %', s.headroom, 5, 0)}
      ${num('inject', 'Inject power every (ft)', s.inject, 1, 0)}${num('reel', 'Reel or string length (ft)', s.reel, 0.1, 0.1)}
      ${num('jumpMax', 'Longest data jump (ft)', s.jumpMax, 1, 1)}${num('slack', 'Cable slack %', s.slack, 5, 0)}
    </div>
    <label class="check"><input type="checkbox" id="nullPx"${s.nullPx ? ' checked' : ''}> Reserve a null pixel before long data jumps</label>
    <label class="check"><input type="checkbox" id="rgbw"${s.rgbw ? ' checked' : ''}> RGBW pixels (four channels)</label>
    <h3 style="margin-top:6px">WLED controller</h3>
    <div class="grid2">
      <label class="field"><span>Board</span><select id="board">${Object.entries(BOARDS)
        .map(
          ([k2, b2]) =>
            `<option value="${k2}"${k2 === s.board ? ' selected' : ''}>${esc(b2.name)}</option>`,
        )
        .join('')}</select></label>
      ${num('maxSeg', 'Max segments in your build', s.maxSeg, 1, 1)}
      ${num('ledsPerPin', 'LEDs per output before splitting', s.ledsPerPin, 50, 1)}${num('maxOutputs', 'Outputs per controller', s.maxOutputs, 1, 1)}
    </div>
    <div class="small mute">Pick the PSRAM entry only if your controller runs a PSRAM firmware build. WLED's guidance for ESP32: about 800 LEDs per pin on 4 outputs for very good frame rates, 512 per pin for the best; 2,048 per output is the hard limit. Long data jumps at the start of an output use WLED's skip setting; jumps mid-output get a null pixel. On an ESP8266, an output on GPIO3 uses five times the driver memory.</div>
    <div class="small mute">Preset draws are typical full-white figures. Check your product's spec sheet; 5 V strips usually need power every 10 to 16 ft, 12 V every 30 ft or so.</div>`
        : `<div class="grid2">${num('strandFt', 'Strand length (ft)', s.strandFt, 1, 1)}${num('strandW', 'Watts per strand', s.strandW, 0.5, 0.1)}${num('maxChain', 'Max strands end to end', s.maxChain, 1, 1)}${num('slack', 'Cord slack %', s.slack, 5, 0)}</div>
    <div class="small mute">Use the maximum end-to-end count printed on the strand's tag; it is often 3 for incandescent C9s and 20 or more for LED minis.</div>`
    }
  </div>
  <div class="card"><h3>Project</h3>
    <label class="field"><span>Name</span><input id="pName" value="${esc(p.name)}"></label>
    <div class="row">${dl ? '<button id="expPng">Save plan image</button><button id="expJson">Export project</button>' : ''}<button id="impJson">Import project</button><input type="file" id="impIn" accept="application/json,.json" hidden></div>
    <button id="delProj" class="${deleteArm ? 'pri' : ''}" style="${deleteArm ? 'border-color:var(--red);color:var(--red)' : ''}">${deleteArm ? 'Tap again to delete this project' : 'Delete project'}</button>
  </div>`;
}

/* ---------- panel events ---------- */
const panel = $('#panel');
panel.addEventListener(
  'pointerdown',
  () => {
    panelPtr = true;
  },
  true,
);
let ptrTimer: ReturnType<typeof setTimeout> | undefined;
const inField = (): boolean => {
  const a = document.activeElement;
  return !!a && panel.contains(a) && a.matches('input,select,textarea');
};
const flushPanel = (): void => {
  if (!panelPending) return;
  if (inField()) {
    panel.addEventListener('focusout', () => setTimeout(flushPanel, 0), { once: true });
    return;
  }
  panelPending = false;
  render();
};
const releasePanel = (): void => {
  clearTimeout(ptrTimer);
  if (!panelPtr) return;
  panelPtr = false;
  setTimeout(flushPanel, 0);
};
document.addEventListener(
  'pointerup',
  () => {
    if (panelPtr) {
      clearTimeout(ptrTimer);
      ptrTimer = setTimeout(releasePanel, 450);
    }
  },
  true,
);
document.addEventListener(
  'click',
  () => {
    if (panelPtr) releasePanel();
  },
  true,
);
document.addEventListener(
  'pointercancel',
  () => {
    if (panelPtr) {
      panelPtr = false;
      setTimeout(flushPanel, 0);
    }
  },
  true,
);
panel.addEventListener('click', (e) => {
  const target = e.target as Element;
  const b = target.closest<HTMLButtonElement>('button');
  const runEl = target.closest<HTMLElement>('[data-run]');
  if (runEl && !b && !target.closest('input,select')) {
    sel = runEl.dataset.run ?? null;
    render();
    return;
  }
  if (!b) return;
  const v = V();
  if (b.dataset.a && runEl && v) {
    const id = runEl.dataset.run,
      i = v.runs.findIndex((r) => r.id === id);
    if (b.dataset.a === 'del') {
      delRun(id as string);
      return;
    }
    mutate(() => {
      const runs = v.runs;
      if (b.dataset.a === 'up' && i > 0) [runs[i - 1], runs[i]] = [runs[i], runs[i - 1]];
      if (b.dataset.a === 'down' && i < runs.length - 1)
        [runs[i + 1], runs[i]] = [runs[i], runs[i + 1]];
      if (b.dataset.a === 'flip') runs[i].rev = !runs[i].rev;
    });
    sel = id ?? null;
    render();
    return;
  }
  if (b.dataset.copy != null) {
    const c = calc().ctrls[+b.dataset.copy];
    if (!c) return;
    const json = segJson(c, proj().settings);
    navigator.clipboard.writeText(json).then(
      () => {
        b.textContent = 'Copied';
      },
      () => {
        b.textContent = 'Copy blocked: select the text';
      },
    );
    return;
  }
  if (b.dataset.mode) {
    const m = b.dataset.mode;
    if (m === 'pixel' || m === 'string')
      mutate(() => {
        proj().settings.mode = m;
      });
    return;
  }
  switch (b.id) {
    case 'optBtn':
      mutate(() => {
        optimize(needView());
      });
      flash('Order and directions updated');
      break;
    case 'aiBtn':
      void suggest();
      break;
    case 'calBtn':
      setTool('cal');
      break;
    case 'startBtn':
      setTool('start');
      break;
    case 'vDel': {
      const cv0 = needView();
      if (armedView === cv0.id) {
        armedView = null;
        drawing = null;
        calDraft = null;
        sel = null;
        mutate(() => {
          const p = proj();
          p.views = p.views.filter((x) => x.id !== cv0.id);
        });
        cur = proj().views[0]?.id || null;
        view.fitted = null;
        const nv = V();
        if (nv) {
          void loadImage(nv);
          fit();
        }
        render();
      } else {
        armedView = cv0.id;
        b.textContent = 'Tap again to remove';
        b.style.color = 'var(--red)';
        clearTimeout(armTimer);
        armTimer = setTimeout(() => {
          armedView = null;
          renderSoon();
        }, 4000);
      }
      break;
    }
    case 'expPng':
      void exportPng();
      break;
    case 'expJson':
      void exportJson();
      break;
    case 'impJson':
      $('#impIn').click();
      break;
    case 'delProj':
      if (!deleteArm) {
        deleteArm = true;
        render();
        setTimeout(() => {
          deleteArm = false;
          if (tab === 'gear') render();
        }, 4000);
      } else {
        deleteArm = false;
        void deleteProject();
      }
      break;
  }
});
panel.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  committedId = t.id || null;
  const v = V(),
    runEl = t.closest<HTMLElement>('[data-run]');
  if (runEl && t.dataset.f && v) {
    const r = v.runs.find((x) => x.id === runEl.dataset.run);
    if (!r) return;
    mutate(() => {
      if (t.dataset.f === 'name') r.name = t.value.slice(0, 60) || 'Run';
      if (t.dataset.f === 'kind' && isKind(t.value)) r.kind = t.value;
      if (t.dataset.f === 'ovr') {
        const n = Number.parseFloat(t.value);
        r.ovr = n > 0 ? Math.min(n, 10000) : null;
      }
    });
    return;
  }
  const p = proj();
  if (t.id === 'vName' && v) {
    mutate(() => {
      v.name = t.value.slice(0, 40) || 'Photo';
    });
    return;
  }
  if (t.id === 'calFt' && v) {
    const n = Number.parseFloat(t.value);
    if (n > 0 && v.cal) {
      const cal = v.cal;
      mutate(() => {
        cal.ft = Math.min(10000, Math.max(0.1, n));
      });
    } else renderSoon();
    return;
  }
  if (t.id === 'newCtrl' && v) {
    mutate(() => {
      v.newCtrl = t.checked;
    });
    return;
  }
  if (t.id === 'linkFt' && v) {
    const n = Number.parseFloat(t.value);
    mutate(() => {
      v.linkFt = n > 0 ? Math.min(n, 5000) : null;
    });
    return;
  }
  if (t.id === 'pName') {
    mutate(() => {
      p.name = t.value.slice(0, 60) || 'House plan';
    });
    return;
  }
  if (t.id === 'preset') {
    const id = t.value;
    const pr: Preset | undefined = isPresetId(id) ? PRESETS[id] : undefined;
    mutate(() => {
      p.settings.preset = id as Settings['preset'];
      if (pr) {
        const rest: Partial<Preset> = { ...pr };
        delete rest.name;
        Object.assign(p.settings, rest);
      }
    });
    return;
  }
  if (t.id === 'nullPx') {
    mutate(() => {
      p.settings.nullPx = t.checked;
    });
    return;
  }
  if (t.id === 'rgbw') {
    mutate(() => {
      p.settings.rgbw = t.checked;
    });
    return;
  }
  if (t.id === 'board') {
    const id = t.value;
    if (isBoardId(id)) {
      const b2 = BOARDS[id];
      mutate(() => {
        p.settings.board = id;
        p.settings.maxSeg = b2.seg;
      });
    }
    return;
  }
  if (t.id === 'impIn') {
    void importJson(t.files?.[0] ?? null);
    t.value = '';
    return;
  }
  if (t.dataset.s) {
    const key = t.dataset.s;
    mutate(() => {
      const loose = p.settings as unknown as Record<string, unknown>;
      loose[key] = key === 'unit' ? t.value : Number.parseFloat(t.value) || 0;
      p.settings = normSettings(p.settings);
      if (['volts', 'unit', 'dens', 'ma', 'reel', 'inject'].includes(key))
        p.settings.preset = 'custom';
    });
  }
});

panel.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement,
    v = V();
  if (!P || !t.matches('input:not([type=checkbox]):not([type=file])')) return;
  const runEl = t.closest<HTMLElement>('[data-run]'),
    r = runEl && v ? v.runs.find((x) => x.id === runEl.dataset.run) : null;
  let val: string | number | undefined;
  if (r && t.dataset.f === 'name') val = r.name;
  else if (r && t.dataset.f === 'ovr') val = pos(r.ovr) ? r.ovr : '';
  else if (t.id === 'vName' && v) val = v.name;
  else if (t.id === 'calFt' && v?.cal) val = v.cal.ft;
  else if (t.id === 'linkFt' && v) val = pos(v.linkFt) ? v.linkFt : '';
  else if (t.id === 'pName') val = P.name;
  else if (t.dataset.s && t.dataset.s in P.settings)
    val = (P.settings as unknown as Record<string, string | number>)[t.dataset.s];
  if (val !== undefined) {
    t.value = String(val);
    t.defaultValue = String(val);
  }
});

/* ---------- export / import ---------- */
let dl: HostDownloads | null = null;
async function exportPng(): Promise<void> {
  const v = V();
  if (!v || !dl) return;
  const c = document.createElement('canvas');
  c.width = v.w;
  c.height = v.h;
  const g = c.getContext('2d');
  if (!g) return;
  const im = imgs[v.id];
  if (im) g.drawImage(im, 0, 0, v.w, v.h);
  const prevSel = sel;
  sel = null;
  overlay(g, v, calc().views[v.id], Math.max(1, v.w / 1400));
  sel = prevSel;
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  try {
    if (!b) throw new Error('The image could not be made');
    await dl.save({
      filename: (proj().name + ' ' + v.name).replace(/[^\w .-]+/g, '').trim() + '.png',
      data: b,
    });
    flash('Plan image saved');
  } catch {
    flash('Save was cancelled');
  }
}
const b2d = (b: Blob): Promise<string> =>
  new Promise((r) => {
    const f = new FileReader();
    f.onload = () => r(toText(f.result));
    f.readAsDataURL(b);
  });
async function exportJson(): Promise<void> {
  if (!dl) return;
  const p = proj();
  const out = structuredClone(p) as Project & { images: Record<string, string> };
  out.images = {};
  for (const v of p.views) {
    let bl: Blob | null | undefined = blobs[v.id];
    const im = imgs[v.id];
    if (!bl && im) {
      try {
        const c = document.createElement('canvas');
        c.width = v.w;
        c.height = v.h;
        c.getContext('2d')?.drawImage(im, 0, 0, v.w, v.h);
        bl = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88));
      } catch {
        /* this photo cannot be re-encoded: the export carries the plan without it */
      }
    }
    if (bl) out.images[v.id] = await b2d(bl);
  }
  try {
    await dl.save({
      filename: (p.name.replace(/[^\w .-]+/g, '').trim() || 'light plan') + '.lightplan.json',
      data: new Blob([JSON.stringify(out)], { type: 'application/json' }),
    });
    flash('Project exported');
  } catch {
    flash('Export was cancelled');
  }
}
async function importJson(f: File | null): Promise<void> {
  if (!f) return;
  try {
    if (f.size > 60e6) throw new Error('file is too large');
    const d = JSON.parse(await f.text()) as unknown;
    const p = normProject(d);
    if (!p) throw new Error('not a light plan');
    const dd = d as Loose;
    const src: Loose = isObj(dd.images) ? dd.images : {};
    const rawViews = dd.views as unknown[];
    p.id = uid();
    p.name = p.name || 'Imported plan';
    p.updated = Date.now();
    p.sample = false;
    for (let i = 0; i < p.views.length; i++) {
      const v = p.views[i],
        rv = rawViews[i],
        old = isObj(rv) ? rv.id : undefined,
        img = old != null ? src[toText(old)] : null;
      v.id = uid();
      v.asset = undefined;
      v.sample = false;
      if (
        typeof img === 'string' &&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)
      ) {
        const [h = '', b64 = ''] = img.split(',');
        const bin = atob(b64),
          u8 = new Uint8Array(bin.length);
        for (let j = 0; j < bin.length; j++) u8[j] = bin.codePointAt(j) as number;
        blobs[v.id] = new Blob([u8], { type: h.slice(5, h.indexOf(';')) });
      }
    }
    await flush();
    if (openProject(p)) {
      scheduleSave();
      flash('Project imported');
    }
  } catch (e) {
    flash('Import failed: ' + (errMessage(e) || 'unreadable file'));
  }
}
async function deleteProject(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  while (saving) await sleep(60);
  const p = proj();
  const id = p.id,
    views = p.views.slice();
  P = null;
  try {
    await idb.del('projects', id);
    for (const v of views) await idb.del('images', v.id);
  } catch {
    /* some local data could not be removed: the project still disappears from the list */
  }
  if (cloud.ok && cloud.db) {
    try {
      await cloud.db.doc('data/users/' + String(cloud.uid) + '/' + id).delete();
    } catch {
      /* the account copy could not be removed: it may reappear in the list */
    }
  }
  const next = (await listProjects()).find((q) => q.id !== id);
  openProject(next || sampleProject());
  flash('Project deleted');
}

/* ---------- projects ---------- */
function openProject(raw: unknown): boolean {
  const prev = P,
    n = normProject(raw);
  if (!n) {
    flash('That project could not be opened');
    return false;
  }
  try {
    P = n;
    hist = [];
    fut = [];
    sel = null;
    drawing = null;
    calDraft = null;
    cur = n.views[0]?.id || null;
    view.fitted = null;
    const v = V();
    if (v) void loadImage(v);
    render();
    void refreshProjList();
    fit();
    draw();
    return true;
  } catch {
    P = prev;
    cur = P?.views[0]?.id || null;
    try {
      render();
    } catch {
      /* the previous project cannot be drawn either: only the message below is left */
    }
    flash('That project could not be opened');
    return false;
  }
}
$('#newProj').onclick = () => {
  void (async () => {
    if (!P) return;
    await flush();
    if (openProject(emptyProject())) scheduleSave();
  })();
};
$<HTMLSelectElement>('#projSel').onchange = (e) => {
  void (async () => {
    const id = (e.target as HTMLSelectElement).value;
    if (!P || id === P.id) return;
    await flush();
    const p = (await listProjects()).find((x) => x.id === id);
    if (p) openProject(p);
  })();
};

/* ---------- boot ---------- */
size();
setTool('select');
const boot = (async () => {
  let list: Project[] = [];
  try {
    list = await listProjects();
  } catch {
    /* no readable projects: start from the sample */
  }
  for (const p of list) if (openProject(p)) break;
  if (!P) openProject(sampleProject());
  setStatus(list.length ? 'Opened from this device' : 'Sample loaded');
})();
void (async () => {
  try {
    const api = window.claude;
    if (!api?.use) return;
    const [db, user, assets, smp, d] = await Promise.all(
      ['db', 'user', 'assets', 'sample', 'downloads'].map((n) => api.use(n).catch(() => null)),
    );
    dl = (d as HostDownloads | null) || null;
    if (smp) {
      try {
        const lim = await (smp as HostSampler).limits();
        if (lim?.images) sample = smp as HostSampler;
      } catch {
        /* the host offers no usable sampler: suggestions stay off */
      }
    }
    if (db && user) {
      try {
        cloud.uid = (await (user as HostUser).id()) || null;
        if (cloud.uid) {
          cloud.db = db as HostDb;
          cloud.assets = assets as HostAssets | null;
          cloud.ok = true;
        }
      } catch {
        /* no signed-in account: local storage only */
      }
    }
    await boot;
    if (cloud.ok) {
      const list = await listProjects();
      if (P && P.sample && !dirty && list.length && !list.some((p) => p.id === (P as Project).id))
        openProject(list[0]);
      else {
        void refreshProjList();
        if (P) for (const v of P.views) if (!imgs[v.id]) void loadImage(v);
      }
    }
    render();
  } catch {
    /* the host could not be reached: the page keeps working on local storage */
  }
})();
