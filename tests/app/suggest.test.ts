import { beforeAll, describe, expect, test } from 'vitest';
import { all, boot, installHost, q, sleep } from './boot.ts';

const reply = {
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
    { name: 'Lone point', kind: 'roof', points: [[0.5, 0.5]] },
    {
      name: 'Odd kind',
      kind: 'nope',
      points: [
        [0.2, 0.9],
        [0.8, 0.9],
      ],
    },
  ],
};

let host: ReturnType<typeof installHost>;

beforeAll(async () => {
  // The JSON call fails, so the page must pull the object out of the surrounding prose.
  host = installHost('Here you go: ' + JSON.stringify(reply) + ' hope that helps', true);
  await boot();
});

const fieldValues = (f: string): string[] =>
  all<HTMLInputElement>(`[data-run] [data-f="${f}"]`).map((e) => e.value);

describe('LPP-T-APP-SUG suggested runs', () => {
  test('LPP-T-APP-SUG-001 a JSON object inside prose adds exactly the runs that have two or more points', async () => {
    const before = all('[data-run]').length;
    const namesBefore = fieldValues('name');
    // The photo loads after the first render, so render the panel again to offer the button.
    q('[data-tab="plan"]').click();
    await sleep(30);
    q('#aiBtn').click();
    await sleep(900);
    expect(q('#status').textContent).toContain('Added');
    expect(all('[data-run]')).toHaveLength(before + 2);
    const added = fieldValues('name').filter((n) => !namesBefore.includes(n));
    expect(added.sort()).toEqual(['Odd kind', 'Ridge']);
    expect(q('#status').textContent).toContain('Added 2 suggested runs');
  });

  test('LPP-T-APP-SUG-002 an unknown kind becomes "other" and a known kind is kept', () => {
    const rows = all('[data-run]');
    const kindOf = (name: string): string | undefined =>
      rows
        .find((r) => r.querySelector<HTMLInputElement>('[data-f="name"]')?.value === name)
        ?.querySelector<HTMLSelectElement>('[data-f="kind"]')?.value;
    expect(kindOf('Ridge')).toBe('roof');
    expect(kindOf('Odd kind')).toBe('other');
  });

  test('LPP-T-APP-SUG-003 a stray closing brace after the JSON makes the suggestion fail visibly and adds nothing', async () => {
    host.reply = 'Here you go: ' + JSON.stringify(reply) + ' hope that helps }';
    const before = all('[data-run]').length;
    q('[data-tab="plan"]').click();
    await sleep(30);
    q('#aiBtn').click();
    await sleep(900);
    expect(q('#status').textContent).toContain('Suggestion failed');
    expect(all('[data-run]')).toHaveLength(before);
  });

  test('LPP-T-APP-SUG-004 text with no JSON object reports that no edges were found', async () => {
    host.reply = 'I could not see any edges.';
    q('[data-tab="plan"]').click();
    await sleep(30);
    q('#aiBtn').click();
    await sleep(900);
    expect(q('#status').textContent).toContain('did not find edges');
  });
});
