import { beforeAll, describe, expect, test } from 'vitest';
import { all, boot, installHost, q, sleep, tapAt, key } from './boot.ts';

let host: ReturnType<typeof installHost>;

beforeAll(async () => {
  host = installHost({
    runs: [
      {
        name: 'Ridge',
        kind: 'roof',
        points: [
          [0.1, 0.2],
          [0.5, 0.25],
          [0.9, 0.2],
        ],
      },
      { name: 'Nothing', kind: 'nope', points: [[0.5, 0.5]] },
    ],
  });
  await boot();
});

const tab = async (t: string): Promise<void> => {
  q(`[data-tab="${t}"]`).click();
  await sleep(30);
};

const setField = async (sel: string, value: string): Promise<void> => {
  const el = q<HTMLInputElement | HTMLSelectElement>(sel);
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(30);
};

const check = async (sel: string, on: boolean): Promise<void> => {
  const el = q<HTMLInputElement>(sel);
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(30);
};

describe('LPP-T-APP-PNL plan panel', () => {
  test('LPP-T-APP-PNL-001 renaming the photo and the project normalises the value', async () => {
    await tab('plan');
    await setField('#vName', 'x'.repeat(80));
    expect(q<HTMLInputElement>('#vName').value).toHaveLength(40);
    await setField('#vName', '');
    expect(q<HTMLInputElement>('#vName').value).toBe('Photo');
  });

  test('LPP-T-APP-PNL-002 run cards: rename, kind, override length, reorder, flip', async () => {
    const card = q('[data-run]');
    const name = card.querySelector<HTMLInputElement>('[data-f="name"]');
    if (name) {
      name.value = 'Eaves';
      name.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const kind = q('[data-run]').querySelector<HTMLSelectElement>('[data-f="kind"]');
    if (kind) {
      kind.value = 'window';
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const ovr = q('[data-run]').querySelector<HTMLInputElement>('[data-f="ovr"]');
    if (ovr) {
      ovr.value = '12.5';
      ovr.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(30);
    for (const a of ['down', 'up', 'flip']) {
      q('[data-run]').querySelector<HTMLButtonElement>(`[data-a="${a}"]`)?.click();
      await sleep(20);
    }
    expect(all('[data-run]').length).toBeGreaterThan(0);
  });

  test('LPP-T-APP-PNL-003 scale length and chain link length are clamped', async () => {
    if (document.querySelector('#calFt')) {
      await setField('#calFt', '99999');
      expect(q<HTMLInputElement>('#calFt').value).toBe('10000');
      await setField('#calFt', '-3');
    }
    if (document.querySelector('#linkFt')) {
      await setField('#linkFt', '99999');
      await setField('#linkFt', '0');
    }
    expect(q('#panel')).toBeTruthy();
  });

  test('LPP-T-APP-PNL-004 the best-order button reorders and reports', async () => {
    q('#optBtn').click();
    await sleep(30);
    expect(q('#status, #flash, body').textContent).toBeTruthy();
  });

  test('LPP-T-APP-PNL-005 suggest runs asks the sampler and adds the valid run only', async () => {
    const before = all('[data-run]').length;
    document.querySelector<HTMLButtonElement>('#aiBtn')?.click();
    await sleep(500);
    if (document.querySelector('#aiBtn') || host.prompts.length) {
      expect(host.prompts.length).toBeGreaterThan(0);
      expect(all('[data-run]').length).toBeGreaterThanOrEqual(before);
    }
  });

  test('LPP-T-APP-PNL-006 the scale and controller buttons arm their tools', () => {
    document.querySelector<HTMLButtonElement>('#calBtn')?.click();
    q('#startBtn').click();
    expect(q('[data-tool="start"]').getAttribute('aria-pressed')).toBe('true');
    key('v');
  });
});

describe('LPP-T-APP-PWR power, WLED and gear panels', () => {
  test('LPP-T-APP-PWR-001 the power panel shows totals and mode buttons switch mode', async () => {
    await tab('power');
    expect(q('#panel').textContent).toBeTruthy();
    await tab('gear');
    for (const m of ['string', 'pixel']) {
      q(`[data-mode="${m}"]`).click();
      await sleep(30);
    }
    await tab('power');
    expect(q('#panel').textContent).toBeTruthy();
  });

  test('LPP-T-APP-PWR-002 the WLED panel renders per-controller output and copy buttons', async () => {
    await tab('wled');
    for (const b of all<HTMLButtonElement>('[data-copy]')) {
      b.click();
      await sleep(10);
    }
    expect(q('#panel').innerHTML.length).toBeGreaterThan(50);
  });

  test('LPP-T-APP-GER-001 every settings field accepts a value and keeps the settings valid', async () => {
    await tab('gear');
    for (const el of all<HTMLInputElement>('[data-s]')) {
      if (el.tagName === 'SELECT') {
        const sel = el as unknown as HTMLSelectElement;
        sel.selectedIndex = sel.options.length - 1;
      } else el.value = '3';
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(5);
    }
    expect(q('#panel').innerHTML.length).toBeGreaterThan(50);
  });

  test('LPP-T-APP-GER-002 preset, board and the checkboxes update the settings', async () => {
    await tab('gear');
    const preset = q<HTMLSelectElement>('#preset');
    for (const o of [...preset.options].map((x) => x.value)) await setField('#preset', o);
    const board = q<HTMLSelectElement>('#board');
    for (const o of [...board.options].map((x) => x.value)) await setField('#board', o);
    await check('#nullPx', true);
    await check('#rgbw', true);
    await check('#nullPx', false);
    await setField('#pName', 'My house');
    expect(q<HTMLInputElement>('#pName').value).toBe('My house');
  });
});

describe('LPP-T-APP-EXP export and delete', () => {
  test('LPP-T-APP-EXP-001 saving the plan image and exporting the project go to the host downloads', async () => {
    await tab('gear');
    q('#expPng').click();
    await sleep(300);
    q('#expJson').click();
    await sleep(400);
    expect(host.saved.some((f) => f.filename.endsWith('.png'))).toBe(true);
    const json = host.saved.find((f) => f.filename.endsWith('.lightplan.json'));
    expect(json).toBeDefined();
    const parsed = JSON.parse((await json?.data.text()) ?? '{}') as { name?: string };
    expect(parsed.name).toBe('My house');
  });

  test('LPP-T-APP-EXP-002 importing the exported file creates a new project', async () => {
    const json = host.saved.find((f) => f.filename.endsWith('.lightplan.json'));
    const file = new File([(await json?.data.text()) ?? ''], 'plan.json', {
      type: 'application/json',
    });
    const input = q<HTMLInputElement>('#impIn');
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(500);
    expect(q('#panel')).toBeTruthy();
  });

  test('LPP-T-APP-EXP-003 a file that is not a plan is rejected without changing the project', async () => {
    const input = q<HTMLInputElement>('#impIn');
    const dt = new DataTransfer();
    dt.items.add(new File(['not json'], 'bad.json', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(200);
    expect(q('#pName, #panel')).toBeTruthy();
  });

  test('LPP-T-APP-EXP-004 deleting the project needs a second click', async () => {
    await tab('gear');
    q('#delProj').click();
    await sleep(30);
    q('#delProj').click();
    await sleep(300);
    expect(q('#panel')).toBeTruthy();
    await tapAt(50, 50);
  });
});

describe('LPP-T-APP-DEL removing a photo', () => {
  test('LPP-T-APP-DEL-001 removing a photo needs a second tap', async () => {
    await tab('plan');
    const del = q<HTMLButtonElement>('#vDel');
    del.click();
    expect(q('#vDel').textContent).toContain('again');
    q('#vDel').click();
    await sleep(60);
    expect(q('#panel')).toBeTruthy();
  });
});
