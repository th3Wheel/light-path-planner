import zlib from 'node:zlib';
import type { Locator, Page, TestInfo } from '@playwright/test';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

/** Generate a minimal valid synthetic PNG (no personal photos) of size w x h. */
function makeTestPng(w: number, h: number): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) {
    row[1 + x * 3] = 30;
    row[2 + x * 3] = 32;
    row[3 + x * 3] = 48;
  }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Synthetic 200x120 PNG fixture for photo upload tests (never a real house photo). */
export const TINY_PNG_BUFFER = makeTestPng(200, 120);

export function isTouchProject(testInfo: TestInfo): boolean {
  return Boolean(testInfo.project.use.hasTouch);
}

/** Tap on touch projects, click on desktop projects. */
export async function activate(locator: Locator, testInfo: TestInfo): Promise<void> {
  if (isTouchProject(testInfo)) {
    await locator.tap();
  } else {
    await locator.click();
  }
}

/** Tap or click a point on the canvas at normalized offsets (fx, fy in 0..1). */
export async function tapCanvas(
  page: Page,
  fx: number,
  fy: number,
  testInfo: TestInfo,
): Promise<void> {
  const box = await page.locator('#cv').boundingBox();
  if (!box) throw new Error('Canvas #cv has no bounding box');
  const x = box.x + box.width * fx;
  const y = box.y + box.height * fy;
  if (isTouchProject(testInfo)) {
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.click(x, y);
  }
}

/** Open the app and wait for the initial sample project to finish booting. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('#views button[data-view]').first().waitFor({ state: 'visible' });
}
