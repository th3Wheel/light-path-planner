import { beforeAll, describe, expect, test, vi } from 'vitest';
import { boot, installHost, q, said, sleep, until } from './boot.ts';

const localProject = (id: string): Promise<{ name: string }> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('light-path-planner', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction('projects', 'readonly').objectStore('projects').get(id);
      get.onerror = () => reject(get.error);
      get.onsuccess = () => {
        db.close();
        resolve(get.result as { name: string });
      };
    };
  });

const plan = (id: string, name: string, updated: number) => ({
  v: 1,
  id,
  name,
  updated,
  views: [{ id: 'v1', name: 'Front', runs: [] }],
});

/** A signed-in account holding two readable projects, one of them raw, and one damaged document. */
const account = {
  fails: false,
  gate: null as Promise<void> | null,
  sets: [] as { path: string; value: Record<string, unknown> }[],
  deleted: [] as string[],
  uploads: 0,
};
const db = {
  doc: (path: string) => ({
    set: async (value: Record<string, unknown>) => {
      if (account.fails) throw new Error('offline');
      account.sets.push({ path, value });
      if (account.gate) await account.gate;
    },
    delete: () => {
      account.deleted.push(path);
      return Promise.resolve();
    },
  }),
  collection: () => ({
    get: () =>
      Promise.resolve({
        docs: [
          { data: () => ({ json: '{broken' }) },
          { data: () => plan('older', 'Older plan', 5) },
          { data: () => ({ json: JSON.stringify(plan('newest', 'Newest plan', 9e13)) }) },
        ],
      }),
  }),
};
const assets = {
  upload: () => {
    account.uploads++;
    return Promise.resolve({ id: 'asset1' });
  },
};

const status = (): string | null => q('#status').textContent;
const rename = (name: string): void => {
  q('[data-tab="gear"]').click();
  const el = q<HTMLInputElement>('#pName');
  el.value = name;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const savedAs = async (name: string, message: string): Promise<void> => {
  rename(name);
  expect(status()).toBe('Saving…');
  await expect.poll(status, { timeout: 3000 }).toBe(message);
};

beforeAll(async () => {
  installHost({ runs: [] }, false, { db, assets, user: { id: () => sleep(150).then(() => 'u1') } });
  await boot();
});

describe('LPP-T-APP-ACC projects in the Claude account', () => {
  test('LPP-T-APP-ACC-001 the newest account project replaces the untouched sample, and a damaged one is skipped', async () => {
    const list = q<HTMLSelectElement>('#projSel');
    await until(() => list.selectedOptions[0]?.text).toBe('Newest plan');
    expect([...list.options].map((o) => o.text)).toEqual(['Newest plan', 'Older plan']);
  });

  test('LPP-T-APP-ACC-002 an edit is saved to the account under the signed-in user', async () => {
    await savedAs('Renamed', 'Saved to your Claude account');
    const last = account.sets.at(-1);
    expect(last?.path).toBe('data/users/u1/newest');
    expect(JSON.parse(String(last?.value.json))).toMatchObject({ id: 'newest', name: 'Renamed' });
    expect(q<HTMLSelectElement>('#projSel').selectedOptions[0]?.text).toBe('Renamed');
  });

  test('LPP-T-APP-ACC-003 the message says which copy was saved when one or both fail', async () => {
    account.fails = true;
    await savedAs('Local only', 'Saved on this device; account save failed');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('full');
    });
    await savedAs('Nowhere', 'Could not save in this browser');
    account.fails = false;
    await savedAs('Account only', 'Saved to your Claude account');
    put.mockRestore();
  });

  test('LPP-T-APP-ACC-004 a new photo is uploaded once and its account copy is recorded', async () => {
    const c = document.createElement('canvas');
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([b ?? new Blob()], 'side.png', { type: 'image/png' }));
    const input = q<HTMLInputElement>('#fileIn');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(() => account.uploads, { timeout: 3000 }).toBe(1);
    await savedAs('With photo', 'Saved to your Claude account');
    expect(account.uploads).toBe(1);
    const saved = JSON.parse(String(account.sets.at(-1)?.value.json)) as {
      views: { asset?: string }[];
    };
    expect(saved.views.map((v) => v.asset)).toEqual([undefined, 'asset1']);
  });

  test('LPP-T-APP-ACC-005 deleting a project also deletes the account copy', async () => {
    q('#delProj').click();
    q('#delProj').click();
    await until(said).toBe('Project deleted');
    expect(account.deleted).toEqual(['data/users/u1/newest']);
    // The list is refreshed after the message.
    await until(() => q<HTMLSelectElement>('#projSel').selectedOptions[0]?.text).toBe('Older plan');
  });

  test('LPP-T-APP-ACC-006 an edit made while a new project waits is saved', async () => {
    let release!: () => void;
    account.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const before = account.sets.length;

    rename('First edit');
    await expect.poll(() => account.sets.length, { timeout: 3000 }).toBeGreaterThan(before);

    q('#newProj').click();
    await sleep(100);

    rename('Edited during wait');
    await sleep(100);

    release();
    account.gate = null;

    await expect
      .poll(async () => (await localProject('older')).name, { timeout: 3000 })
      .toBe('Edited during wait');
  });
});
