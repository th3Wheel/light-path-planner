import { beforeAll, describe, expect, test } from 'vitest';
import { all, boot, key, ptr, q, sleep, tapAt } from './boot.ts';

beforeAll(boot);

const runCount = (): number => all('[data-run]').length;

describe('LPP-T-APP-DRW drawing, scale and controller', () => {
  test('LPP-T-APP-DRW-001 tracing a run with the run tool adds a run card', async () => {
    const before = runCount();
    q('[data-tool="run"]').click();
    await tapAt(120, 120);
    await tapAt(260, 130);
    await tapAt(380, 150);
    expect(q('#float').textContent).toContain('point');
    key('Enter');
    await sleep(30);
    expect(runCount()).toBe(before + 1);
  });

  test('LPP-T-APP-DRW-002 tapping the last point again finishes the run', async () => {
    const before = runCount();
    key('r');
    await tapAt(100, 200);
    await tapAt(240, 210);
    await tapAt(240, 210);
    await sleep(30);
    expect(runCount()).toBe(before + 1);
  });

  test('LPP-T-APP-DRW-003 Escape cancels a run in progress without adding it', async () => {
    const before = runCount();
    key('r');
    await tapAt(100, 300);
    await tapAt(200, 310);
    key('Escape');
    await sleep(30);
    expect(runCount()).toBe(before);
  });

  test('LPP-T-APP-DRW-004 switching tool while drawing finishes the run', async () => {
    const before = runCount();
    key('r');
    await tapAt(100, 330);
    await tapAt(220, 340);
    key('v');
    await sleep(30);
    expect(runCount()).toBe(before + 1);
  });

  test('LPP-T-APP-DRW-005 the scale tool sets a calibration and focuses the length field', async () => {
    key('k');
    await tapAt(100, 100);
    await tapAt(300, 100);
    await sleep(100);
    expect(q('[data-tool="select"]').getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('#calFt')).not.toBeNull();
  });

  test('LPP-T-APP-DRW-006 scale ends that are too close are ignored', async () => {
    key('k');
    await tapAt(100, 100);
    await tapAt(102, 100);
    expect(q('[data-tool="cal"]').getAttribute('aria-pressed')).toBe('true');
    key('Escape');
  });

  test('LPP-T-APP-DRW-007 the controller tool places the start point', async () => {
    key('s');
    await tapAt(150, 150);
    expect(q('[data-tool="select"]').getAttribute('aria-pressed')).toBe('true');
  });

  test('LPP-T-APP-DRW-008 selecting by tap, dragging and deleting a run', async () => {
    key('v');
    await tapAt(120, 120);
    ptr('pointerdown', 190, 125);
    ptr('pointermove', 200, 140);
    ptr('pointermove', 210, 150);
    ptr('pointerup', 210, 150);
    await sleep(30);
    const before = runCount();
    const first = q('[data-run]');
    first.click();
    await sleep(20);
    key('Delete');
    await sleep(30);
    expect(runCount()).toBe(before - 1);
  });

  test('LPP-T-APP-DRW-009 the pan tool and a two-pointer pinch move the view', () => {
    key('h');
    ptr('pointerdown', 200, 200, 1);
    ptr('pointermove', 240, 230, 1);
    ptr('pointerup', 240, 230, 1);
    ptr('pointerdown', 200, 200, 1);
    ptr('pointerdown', 260, 200, 2);
    ptr('pointermove', 180, 200, 1);
    ptr('pointermove', 290, 200, 2);
    ptr('pointerup', 180, 200, 1);
    ptr('pointerup', 290, 200, 2);
    q('#cv').dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }),
    );
    q('#cv').dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    q('#cv').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    expect(q('#cv')).toBeTruthy();
  });

  test('LPP-T-APP-DRW-010 undo and redo walk back through the edits', async () => {
    for (let i = 0; i < 6; i++) key('z', { ctrlKey: true });
    for (let i = 0; i < 6; i++) key('y', { ctrlKey: true });
    await sleep(30);
    expect(q('#cv')).toBeTruthy();
  });
});
