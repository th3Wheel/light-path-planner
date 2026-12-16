import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../../src/config.ts';
import { ledMemory } from '../../src/ledMemory.ts';
import type { BoardId, Output } from '../../src/types.ts';

function makeOuts(count: number, len: number, skip = 0): Output[] {
  return Array.from({ length: count }, (_, i) => ({
    start: i * len,
    leds: len,
    len,
    skip,
    dataFt: null,
    dataKnown: false,
    why: '',
    first: i === 0,
  }));
}

describe('ledMemory against WLED 16.0.1 boundary cases', () => {
  it('ESP32-S3 12x700 RGB fails boot check at output 11 (index 10)', () => {
    const m = ledMemory({ outs: makeOuts(12, 700) }, { rgbw: false }, BOARDS.s3);
    expect(m.fail).toBe(10);
    expect(m.i2sOuts).toBe(8);
    expect(m.bootKB).toBeGreaterThan(BOARDS.s3.mem + 1);
  });

  it('ESP32-S2 5x200 RGB passes both settings-page and boot checks', () => {
    const m = ledMemory({ outs: makeOuts(5, 200) }, { rgbw: false }, BOARDS.s2);
    expect(m.fail).toBe(-1);
    expect(m.overUI).toBe(false);
    expect(m.i2sOuts).toBe(1);
    expect(m.uiKB).toBeLessThanOrEqual(BOARDS.s2.mem);
    expect(m.bootKB).toBeLessThanOrEqual(BOARDS.s2.mem + 1);
  });

  it('ESP8266 1x744 RGB passes and 1x745 is rejected by the settings page', () => {
    const pass = ledMemory({ outs: makeOuts(1, 744) }, { rgbw: false }, BOARDS.esp8266);
    expect(pass.fail).toBe(-1);
    expect(pass.overUI).toBe(false);
    expect(pass.uiKB).toBeLessThanOrEqual(8);

    const fail = ledMemory({ outs: makeOuts(1, 745) }, { rgbw: false }, BOARDS.esp8266);
    expect(fail.overUI).toBe(true);
    expect(fail.fail).toBe(-1);
    expect(fail.uiKB).toBeGreaterThan(8);
  });

  it('esp8266dma 1x356 RGB passes and 1x357 fails', () => {
    const pass = ledMemory({ outs: makeOuts(1, 356) }, { rgbw: false }, BOARDS.esp8266dma);
    expect(pass.fail).toBe(-1);
    expect(pass.overUI).toBe(false);
    expect(pass.uiKB).toBeLessThanOrEqual(8);

    const fail = ledMemory({ outs: makeOuts(1, 357) }, { rgbw: false }, BOARDS.esp8266dma);
    expect(fail.overUI).toBe(true);
    expect(fail.uiKB).toBeGreaterThan(8);
  });

  it('accounts for RGBW 4-channel buffers and skipped LEDs', () => {
    const rgb = ledMemory({ outs: makeOuts(2, 400, 0) }, { rgbw: false }, BOARDS.esp32);
    const rgbw = ledMemory({ outs: makeOuts(2, 400, 0) }, { rgbw: true }, BOARDS.esp32);
    const skipped = ledMemory({ outs: makeOuts(2, 400, 10) }, { rgbw: false }, BOARDS.esp32);

    expect(rgbw.uiKB).toBeGreaterThan(rgb.uiKB);
    expect(rgbw.bootKB).toBeGreaterThan(rgb.bootKB);
    expect(skipped.uiKB).toBeGreaterThan(rgb.uiKB);
    expect(skipped.bootKB).toBeGreaterThan(rgb.bootKB);
  });

  it('scales shared I2S DMA buffer 8x when parallel (always on S3, 2+ I2S on ESP32/S2)', () => {
    const s2OneI2s = ledMemory({ outs: makeOuts(5, 100) }, { rgbw: false }, BOARDS.s2);
    const s2TwoI2s = ledMemory({ outs: makeOuts(6, 100) }, { rgbw: false }, BOARDS.s2);
    expect(s2TwoI2s.dmaKB).toBeCloseTo(s2OneI2s.dmaKB * 8, 6);

    const s3OneI2s = ledMemory({ outs: makeOuts(5, 100) }, { rgbw: false }, BOARDS.s3);
    expect(s3OneI2s.dmaKB).toBeCloseTo((3 * 100 * 3 * 8) / 1024, 6);
  });

  it('is monotonic in LED count and returns finite non-negative KB (property)', () => {
    const boardIds = Object.keys(BOARDS) as BoardId[];
    fc.assert(
      fc.property(
        fc.constantFrom(...boardIds),
        fc.boolean(),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 500 }),
        fc.integer({ min: 1, max: 200 }),
        (boardId, rgbw, count, len, extra) => {
          const bd = BOARDS[boardId];
          const a = ledMemory({ outs: makeOuts(count, len) }, { rgbw }, bd);
          const b = ledMemory({ outs: makeOuts(count, len + extra) }, { rgbw }, bd);
          expect(a.uiKB).toBeGreaterThanOrEqual(0);
          expect(a.bootKB).toBeGreaterThanOrEqual(0);
          expect(a.dmaKB).toBeGreaterThanOrEqual(0);
          expect(b.uiKB).toBeGreaterThanOrEqual(a.uiKB);
        },
      ),
    );
  });
});
