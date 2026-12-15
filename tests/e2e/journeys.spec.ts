import { expect, test } from '@playwright/test';
import { TINY_PNG_BUFFER, activate, openApp, tapCanvas } from './helpers.ts';

test('[LPP-E2E-001] add a photo to start a new plan', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#sampleNote')).toBeVisible();

  await page.locator('#fileIn').setInputFiles({
    name: 'house-front.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });

  await expect(page.locator('#sampleNote')).toBeHidden();
  await expect(page.locator('#views button[data-view]')).toHaveCount(1);
  await expect(page.locator('#views button[data-view]').first()).toHaveText('Front');
  await expect(page.locator('#empty')).not.toHaveClass(/show/);
  await expect(page.locator('#panel')).toContainText('No scale yet.');
});

test('[LPP-E2E-002] set scale reference on a photo', async ({ page }, testInfo) => {
  await openApp(page);
  await page.locator('#fileIn').setInputFiles({
    name: 'house-front.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });

  await activate(page.locator('[data-tool="cal"]'), testInfo);
  await tapCanvas(page, 0.25, 0.5, testInfo);
  await tapCanvas(page, 0.75, 0.5, testInfo);

  const calFt = page.locator('#calFt');
  await expect(calFt).toBeVisible();
  await calFt.fill('20');
  await calFt.press('Enter');

  await expect(calFt).toHaveValue('20');
  await expect(page.locator('#panel')).toContainText('px per ft');
});

test('[LPP-E2E-003] trace a light run on the canvas', async ({ page }, testInfo) => {
  await openApp(page);
  const runsBefore = await page.locator('#panel .run').count();

  await activate(page.locator('[data-tool="run"]'), testInfo);
  await tapCanvas(page, 0.2, 0.3, testInfo);
  await tapCanvas(page, 0.5, 0.3, testInfo);
  await activate(page.locator('#fFinish'), testInfo);

  await expect(page.locator('#panel .run')).toHaveCount(runsBefore + 1);
  await expect(page.locator('#panel .run.sel')).toHaveCount(1);
  await expect(page.locator('#panel .run.sel input[data-f="name"]')).toHaveValue(
    `Run ${runsBefore + 1}`,
  );
});

test('[LPP-E2E-004] reorder runs manually and with Find best order', async ({ page }, testInfo) => {
  await openApp(page);
  const nameInputs = page.locator('#panel .run input[data-f="name"]');
  const firstBefore = await nameInputs.nth(0).inputValue();
  const secondBefore = await nameInputs.nth(1).inputValue();

  // Move the first run down
  await activate(page.locator('#panel .run').nth(0).locator('button[data-a="down"]'), testInfo);
  await expect(nameInputs.nth(0)).toHaveValue(secondBefore);
  await expect(nameInputs.nth(1)).toHaveValue(firstBefore);

  // Run Find best order
  await activate(page.locator('#optBtn'), testInfo);
  await expect(page.locator('#status')).toHaveText('Order and directions updated');
  await expect(page.locator('#panel .run')).toHaveCount(4);
});

test('[LPP-E2E-005] export and import a project JSON file', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const saved: { filename: string; text: string }[] = [];
    (window as unknown as { __exported?: typeof saved }).__exported = saved;
    window.claude = {
      use: (name: string) => {
        if (name === 'downloads') {
          return Promise.resolve({
            save: async ({ filename, data }: { filename: string; data: Blob }) => {
              saved.push({ filename, text: await data.text() });
            },
          });
        }
        return Promise.resolve(null);
      },
    };
  });

  await openApp(page);
  await activate(page.locator('#tab-gear'), testInfo);
  await page.locator('#pName').fill('Exported House');
  await page.locator('#pName').blur();
  await expect(page.locator('#pName')).toHaveValue('Exported House');

  await activate(page.locator('#expJson'), testInfo);
  await expect(page.locator('#status')).toHaveText('Project exported');

  const exported = await page.evaluate(() => {
    const list = (window as unknown as { __exported?: { filename: string; text: string }[] })
      .__exported;
    return list?.[0] ?? null;
  });
  expect(exported).not.toBeNull();
  expect(exported?.filename).toBe('Exported House.lightplan.json');

  // Switch to a blank project, then re-import the exported JSON
  await activate(page.locator('#newProj'), testInfo);
  await expect(page.locator('#views button[data-view]')).toHaveCount(0);

  await activate(page.locator('#tab-gear'), testInfo);
  await page.locator('#impIn').setInputFiles({
    name: exported?.filename ?? 'plan.lightplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exported?.text ?? '{}', 'utf8'),
  });

  await expect(page.locator('#status')).toHaveText('Project imported');
  await expect(page.locator('#pName')).toHaveValue('Exported House');
  await expect(page.locator('#views button[data-view]')).toHaveCount(1);
});

test('[LPP-E2E-006] inspect Power & parts and WLED segment JSON output', async ({
  page,
}, testInfo) => {
  await openApp(page);

  await activate(page.locator('#tab-power'), testInfo);
  await expect(page.locator('#panel')).toContainText('Controller 1');
  await expect(page.locator('#panel')).toContainText('Shopping list');

  await activate(page.locator('#tab-wled'), testInfo);
  await expect(page.locator('#panel')).toContainText('Built for WLED 16.0.1');

  const jsonText = await page.locator('#panel pre code').first().textContent();
  expect(jsonText).toBeTruthy();
  const parsed = JSON.parse(jsonText ?? '{}') as {
    on: boolean;
    seg: { id: number; start?: number; stop: number; n?: string }[];
  };
  expect(parsed.on).toBe(true);
  expect(parsed.seg).toHaveLength(32);
  expect(parsed.seg.slice(0, 4).every((s) => typeof s.start === 'number' && s.stop > s.start)).toBe(
    true,
  );
  expect(parsed.seg[4]).toEqual({ id: 4, stop: 0 });
});
