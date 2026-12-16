import { expect, test } from '@playwright/test';
import { activate, openApp } from './helpers.ts';

test('[LPP-REG-001] hostile project import does not inject markup or execute scripts', async ({
  page,
}, testInfo) => {
  await openApp(page);
  await activate(page.locator('#tab-gear'), testInfo);

  const xssName = '<img src=x onerror="window.__xss=1">';
  const hostile = {
    v: 1,
    id: 'bad<script>id',
    name: xssName,
    updated: 1,
    settings: { board: '<script>', volts: 12 },
    views: [
      {
        id: 'v<1>',
        name: '<b>Front</b>',
        w: 1000,
        h: 750,
        newCtrl: true,
        cal: { a: [0, 0], b: [100, 0], ft: 10 },
        start: [10, 10],
        runs: [
          {
            id: 'r<1>',
            name: '"><script>window.__xss=2</script>',
            kind: 'roof',
            pts: [
              [10, 10],
              [110, 10],
            ],
            rev: false,
            ovr: null,
          },
        ],
      },
    ],
    images: {
      'v<1>': 'data:text/html;base64,PHNjcmlwdD53aW5kb3cuX194c3M9Mzwvc2NyaXB0Pg==',
    },
  };

  await page.locator('#impIn').setInputFiles({
    name: 'hostile.lightplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(hostile), 'utf8'),
  });

  await expect(page.locator('#status')).toHaveText('Project imported');

  // Check across Plan, Power, WLED, and Lights tabs that no injected elements or scripts ran.
  for (const tabId of ['#tab-plan', '#tab-power', '#tab-wled', '#tab-gear']) {
    await activate(page.locator(tabId), testInfo);
    expect(await page.locator('#panel img, #panel script, #views b, header img').count()).toBe(0);
    const xss = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss ?? 0);
    expect(xss).toBe(0);
  }
});

test('[LPP-REG-002] tap or click on a panel button right after editing an input applies both', async ({
  page,
}, testInfo) => {
  await openApp(page);

  const firstRun = page.locator('#panel .run').nth(0);
  const nameInput = firstRun.locator('input[data-f="name"]');
  const secondBefore = await page
    .locator('#panel .run')
    .nth(1)
    .locator('input[data-f="name"]')
    .inputValue();

  // Edit the first run's name without blurring, then immediately tap/click its Move later button.
  await nameInput.fill('Edited Eave');
  await activate(firstRun.locator('button[data-a="down"]'), testInfo);

  // Both the rename AND the move-down must have taken effect.
  await expect(page.locator('#panel .run').nth(0).locator('input[data-f="name"]')).toHaveValue(
    secondBefore,
  );
  await expect(page.locator('#panel .run').nth(1).locator('input[data-f="name"]')).toHaveValue(
    'Edited Eave',
  );
});

test('[LPP-REG-003] opening a select right after editing an input does not detach the select', async ({
  page,
}, testInfo) => {
  await openApp(page);

  const firstRun = page.locator('#panel .run').nth(0);
  const nameInput = firstRun.locator('input[data-f="name"]');
  const kindSelect = firstRun.locator('select[data-f="kind"]');

  const originalSelect = await kindSelect.elementHandle();
  if (!originalSelect) throw new Error('Run kind select was not found');

  await nameInput.fill('Porch Trim');
  await activate(kindSelect, testInfo);

  // The original select must remain connected and focused.
  const isConnectedAndFocused = await originalSelect.evaluate(
    (el) => el.isConnected && document.activeElement === el,
  );
  expect(isConnectedAndFocused).toBe(true);

  await kindSelect.selectOption('eave');
  await expect(kindSelect).toHaveValue('eave');
  await expect(page.locator('#panel .run').nth(0).locator('input[data-f="name"]')).toHaveValue(
    'Porch Trim',
  );
});

test('[LPP-REG-004] pressing Tab after editing a panel input preserves focus and selects the next text input', async ({
  page,
}, testInfo) => {
  await openApp(page);
  await activate(page.locator('#tab-gear'), testInfo);

  const maxOutputs = page.locator('#maxOutputs');
  await maxOutputs.fill('6');
  await maxOutputs.press('Tab');

  // Wait for deferred next-tick render() to complete.
  await page.waitForTimeout(50);

  const focusState = await page.evaluate(() => {
    const el = document.activeElement as HTMLInputElement | null;
    return {
      id: el?.id ?? null,
      valLen: el?.value?.length ?? 0,
      selStart: el?.selectionStart ?? null,
      selEnd: el?.selectionEnd ?? null,
    };
  });

  expect(focusState.id).toBe('pName');
  expect(focusState.selStart).toBe(0);
  expect(focusState.selEnd).toBe(focusState.valLen);
  expect(focusState.valLen).toBeGreaterThan(0);
});

test('[LPP-REG-005] out-of-range numeric input immediately displays its clamped stored value', async ({
  page,
}, testInfo) => {
  await openApp(page);
  await activate(page.locator('#tab-gear'), testInfo);

  const bright = page.locator('#bright');
  await bright.fill('999');
  // Move focus to another input in the panel so renderSoon may defer while inField() is true;
  // the committed field must still immediately show its clamped value (100).
  await activate(page.locator('#headroom'), testInfo);
  await expect(page.locator('#bright')).toHaveValue('100');

  const ledsPerPin = page.locator('#ledsPerPin');
  await ledsPerPin.fill('99999');
  await ledsPerPin.blur();
  await expect(page.locator('#ledsPerPin')).toHaveValue('2048');
});

test('[LPP-REG-008] switching projects immediately after an edit flushes and preserves the prior project', async ({
  page,
}, testInfo) => {
  await openApp(page);

  // Create Project A
  await activate(page.locator('#newProj'), testInfo);
  await activate(page.locator('#tab-gear'), testInfo);
  await page.locator('#pName').fill('Project Alpha');
  await page.locator('#pName').blur();
  await expect(page.locator('#status')).toHaveText('Saved on this device', { timeout: 3000 });

  // Create Project B
  await activate(page.locator('#newProj'), testInfo);
  await page.locator('#pName').fill('Project Beta');
  await page.locator('#pName').blur();
  await expect(page.locator('#status')).toHaveText('Saved on this device', { timeout: 3000 });

  // Edit Project B (starts 900ms debounce timer), then IMMEDIATELY switch to Project Alpha before debounce fires
  await page.locator('#pName').fill('Project Beta Updated');
  await page.locator('#pName').blur();
  await expect(page.locator('#status')).toHaveText('Saving…');

  const alphaId = await page
    .locator('#projSel option', { hasText: 'Project Alpha' })
    .getAttribute('value');
  expect(alphaId).toBeTruthy();
  await page.locator('#projSel').selectOption(alphaId);
  await expect(page.locator('#pName')).toHaveValue('Project Alpha');

  // Switch back to Project Beta and confirm its pre-switch edit was flushed and persisted
  const betaId = await page
    .locator('#projSel option', { hasText: 'Project Beta Updated' })
    .getAttribute('value');
  expect(betaId).toBeTruthy();
  await page.locator('#projSel').selectOption(betaId);
  await expect(page.locator('#pName')).toHaveValue('Project Beta Updated');
});

test('[LPP-REG-009] importing a huge project renders in the browser without freezing', async ({
  page,
}, testInfo) => {
  await openApp(page);
  await activate(page.locator('#tab-gear'), testInfo);

  const huge = {
    v: 1,
    id: 'hugeproj',
    name: 'Huge Plan',
    updated: 1,
    settings: { inject: 1, ledsPerPin: 800, board: 's3' },
    views: [
      {
        id: 'v1',
        name: 'Front',
        w: 1400,
        h: 900,
        newCtrl: true,
        cal: { a: [0, 0], b: [10, 0], ft: 10 },
        start: [0, 0],
        runs: Array.from({ length: 120 }, (_, i) => ({
          id: `r${i}`,
          name: `Run ${i + 1}`,
          kind: 'roof',
          pts: [
            [10 + i * 5, 100],
            [60 + i * 5, 200],
          ],
          rev: false,
          ovr: 50000,
        })),
      },
    ],
  };

  const t0 = Date.now();
  await page.locator('#impIn').setInputFiles({
    name: 'huge.lightplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(huge), 'utf8'),
  });

  await expect(page.locator('#status')).toHaveText('Project imported');
  await activate(page.locator('#tab-wled'), testInfo);
  await expect(page.locator('#panel')).toContainText('Controller 1');
  expect(Date.now() - t0).toBeLessThan(10000);
});
