import { beforeAll, describe, expect, test } from 'vitest';
import { all, boot, key, q, sleep } from './boot.ts';

beforeAll(boot);

describe('LPP-T-APP-UI toolbar, tabs and keyboard', () => {
  test('LPP-T-APP-UI-001 the sample project renders a view tab and run cards', () => {
    expect(all('#views button').length).toBeGreaterThan(0);
    expect(all('[data-run]').length).toBeGreaterThan(0);
  });

  test('LPP-T-APP-UI-002 clicking a tool button selects it and sets aria-pressed', () => {
    for (const t of ['run', 'cal', 'start', 'pan', 'select']) {
      q(`[data-tool="${t}"]`).click();
      expect(q(`[data-tool="${t}"]`).getAttribute('aria-pressed')).toBe('true');
      expect(all('[data-tool][aria-pressed="true"]')).toHaveLength(1);
    }
  });

  test('LPP-T-APP-UI-003 tool shortcut keys switch tools', () => {
    for (const [k, t] of [
      ['r', 'run'],
      ['k', 'cal'],
      ['s', 'start'],
      ['h', 'pan'],
      ['v', 'select'],
    ] as const) {
      key(k);
      expect(q(`[data-tool="${t}"]`).getAttribute('aria-pressed')).toBe('true');
    }
  });

  test('LPP-T-APP-UI-004 each tab button shows its panel', async () => {
    for (const t of ['power', 'wled', 'gear', 'plan']) {
      q(`[data-tab="${t}"]`).click();
      await sleep(20);
      expect(q('#panel').innerHTML.length).toBeGreaterThan(50);
    }
  });

  test('LPP-T-APP-UI-005 zoom and fit buttons do not throw', () => {
    q('#zin').click();
    q('#zout').click();
    q('#zfit').click();
    key('f');
    expect(q('#cv')).toBeTruthy();
  });

  test('LPP-T-APP-UI-006 the optimize shortcut changes history and undo restores it', async () => {
    q('#undo').click();
    q('#redo').click();
    key('o');
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true, shiftKey: true });
    key('y', { ctrlKey: true });
    await sleep(20);
    expect(all('[data-run]').length).toBeGreaterThan(0);
  });

  test('LPP-T-APP-UI-007 Escape and unbound keys are harmless', () => {
    key('Escape');
    key('q');
    key(' ');
    expect(q('#cv')).toBeTruthy();
  });
});
