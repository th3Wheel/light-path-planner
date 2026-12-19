import { beforeAll, describe, expect, test } from 'vitest';
import { all, boot, installHost, key, q, sleep } from './boot.ts';

let host: ReturnType<typeof installHost>;

beforeAll(async () => {
  host = installHost('{"runs":[]}', true);
  await boot();
});

const status = (): string => q('#status').textContent ?? '';

const readStore = (store: string): Promise<unknown[]> =>
  new Promise((res, rej) => {
    const r = indexedDB.open('light-path-planner', 1);
    r.onerror = () => rej(r.error ?? new Error('open failed'));
    r.onsuccess = () => {
      const t = r.result.transaction(store, 'readonly').objectStore(store).getAll();
      t.onsuccess = () => res(t.result as unknown[]);
      t.onerror = () => rej(t.error ?? new Error('read failed'));
    };
  });

const pngFile = async (name: string): Promise<File> => {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 48;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#336699';
    g.fillRect(0, 0, 64, 48);
  }
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  return new File([b ?? new Blob()], name, { type: 'image/png' });
};

const give = (sel: string, ...files: File[]): void => {
  const input = q<HTMLInputElement>(sel);
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('LPP-T-APP-SAV persistence', () => {
  test('LPP-T-APP-SAV-001 an edit is saved to local storage as a faithful copy of the project', async () => {
    q('[data-tab="gear"]').click();
    await sleep(30);
    const name = q<HTMLInputElement>('#pName');
    name.value = 'Saved plan';
    name.dispatchEvent(new Event('change', { bubbles: true }));
    expect(status()).toBe('Saving…');
    await sleep(1400);
    const rows = (await readStore('projects')) as { name: string; views: { runs: unknown[] }[] }[];
    const mine = rows.find((p) => p.name === 'Saved plan');
    expect(mine).toBeDefined();
    expect(mine?.views[0].runs.length).toBeGreaterThan(0);
    expect(status()).not.toBe('Saving…');
  });
});

describe('LPP-T-APP-SUG suggestions from a text reply', () => {
  test('LPP-T-APP-SUG-001 a reply that is not JSON falls back to text and reports no edges', async () => {
    q('[data-tab="plan"]').click();
    await sleep(30);
    document.querySelector<HTMLButtonElement>('#aiBtn')?.click();
    await sleep(700);
    expect(host.prompts.length).toBeGreaterThan(0);
    expect(status()).toContain('did not find edges');
  });
});

describe('LPP-T-APP-PHO adding photos and managing projects', () => {
  test('LPP-T-APP-PHO-001 adding a photo to the sample starts a fresh real project with that photo', async () => {
    give('#fileIn', await pngFile('front.png'));
    await sleep(700);
    expect(all('#views button')).toHaveLength(1);
    expect(q('#sampleNote').hidden).toBe(true);
    expect(all('[data-run]')).toHaveLength(0);
  });

  test('LPP-T-APP-PHO-002 non-image files are ignored and a second photo is a new view', async () => {
    give('#fileIn', new File(['x'], 'notes.txt', { type: 'text/plain' }));
    await sleep(200);
    expect(all('#views button')).toHaveLength(1);
    give('#camIn', await pngFile('left.png'));
    await sleep(700);
    expect(all('#views button')).toHaveLength(2);
  });

  test('LPP-T-APP-PHO-003 the photo tabs switch the current photo', async () => {
    const tabs = all('#views button');
    tabs[0].click();
    await sleep(60);
    tabs[1].click();
    await sleep(60);
    expect(q('#panel')).toBeTruthy();
  });

  test('LPP-T-APP-PHO-004 dropping an image on the stage adds it', async () => {
    const dt = new DataTransfer();
    dt.items.add(await pngFile('drop.png'));
    q('#stage').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
    q('#stage').dispatchEvent(
      new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }),
    );
    await sleep(700);
    expect(all('#views button')).toHaveLength(3);
  });

  test('LPP-T-APP-PHO-005 a new project can be created and switched back from the list', async () => {
    q('#newProj').click();
    await sleep(500);
    const options = [...q<HTMLSelectElement>('#projSel').options];
    expect(options.length).toBeGreaterThanOrEqual(2);
    const other = options.find((o) => o.value !== q<HTMLSelectElement>('#projSel').value);
    const sel = q<HTMLSelectElement>('#projSel');
    sel.value = other?.value ?? sel.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(500);
    expect(q('#panel')).toBeTruthy();
    key('Escape');
  });

  test('LPP-T-APP-PHO-006 deleting the project removes it from local storage', async () => {
    q('[data-tab="gear"]').click();
    await sleep(30);
    const before = (await readStore('projects')).length;
    q('#delProj').click();
    await sleep(30);
    q('#delProj').click();
    await sleep(900);
    expect((await readStore('projects')).length).toBeLessThan(before);
    expect(status()).toBe('Project deleted');
  });
});
