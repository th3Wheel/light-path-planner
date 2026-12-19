import { describe, expect, it } from 'vitest';
import { BOARDS } from '../../src/config.ts';
import { ledMemory } from '../../src/ledMemory.ts';
import { outputs } from './helpers.ts';

const rgb = { rgbw: false };
const rgbw = { rgbw: true };

/* Expected results are the WLED 16.0.1 boundary cases recorded in issue #7 and ADR-0002. */
describe('ledMemory against WLED 16.0.1 boundaries', () => {
  it('LPP-T-MEM-001 S3 with 12 outputs of 700 LEDs fails at the 11th output', () => {
    const m = ledMemory(outputs(Array.from({ length: 12 }, () => 700)), rgb, BOARDS.s3);
    expect(m.fail).toBe(10);
    expect(m.overUI).toBe(false);
    expect(m.i2sOuts).toBe(8);
    expect(m.dmaKB).toBeCloseTo(50400 / 1024, 6);
  });

  it('LPP-T-MEM-002 S3 with 10 outputs of 700 LEDs still fits', () => {
    const m = ledMemory(outputs(Array.from({ length: 10 }, () => 700)), rgb, BOARDS.s3);
    expect(m.fail).toBe(-1);
    expect(m.overUI).toBe(false);
  });

  it('LPP-T-MEM-003 S2 with 5 outputs of 200 LEDs passes', () => {
    const m = ledMemory(outputs(Array.from({ length: 5 }, () => 200)), rgb, BOARDS.s2);
    expect(m.fail).toBe(-1);
    expect(m.overUI).toBe(false);
    expect(m.i2sOuts).toBe(1);
    expect(m.uiKB).toBeCloseTo(15200 / 1024, 6);
  });

  it('LPP-T-MEM-004 ESP8266 accepts 744 LEDs on one output and rejects 745', () => {
    expect(ledMemory(outputs([744]), rgb, BOARDS.esp8266).overUI).toBe(false);
    expect(ledMemory(outputs([745]), rgb, BOARDS.esp8266).overUI).toBe(true);
    expect(ledMemory(outputs([744]), rgb, BOARDS.esp8266).uiKB).toBeCloseTo(8184 / 1024, 6);
  });

  it('LPP-T-MEM-005 ESP8266 on the GPIO3 DMA pin accepts 356 LEDs and rejects 357', () => {
    expect(ledMemory(outputs([356]), rgb, BOARDS.esp8266dma).overUI).toBe(false);
    expect(ledMemory(outputs([357]), rgb, BOARDS.esp8266dma).overUI).toBe(true);
  });

  it('LPP-T-MEM-006 four-channel LEDs use more memory: ESP8266 limit drops to 682', () => {
    expect(ledMemory(outputs([682]), rgbw, BOARDS.esp8266).overUI).toBe(false);
    expect(ledMemory(outputs([683]), rgbw, BOARDS.esp8266).overUI).toBe(true);
  });

  it('LPP-T-MEM-007 skipped LEDs count toward memory', () => {
    expect(ledMemory(outputs([744], 1), rgb, BOARDS.esp8266).overUI).toBe(true);
  });

  it('LPP-T-MEM-008 an empty controller uses no memory and reports no failure', () => {
    const m = ledMemory(outputs([]), rgb, BOARDS.esp32);
    expect(m).toMatchObject({ uiKB: 0, bootKB: 0, dmaKB: 0, fail: -1, overUI: false, i2sOuts: 0 });
  });
});
