import { SZ_BUS } from './config.ts';
import type { Board, Controller, LedMemory, Settings } from './types.ts';

/* LED memory as WLED 16.0.1 checks it. UI (settings_leds.htm getMem): pixel buffers 8 B/LED + driver buffer + shared I2S DMA.
   Boot (FX_fcn.cpp finalizeInit): each output is checked against MAX_LED_MEMORY+1 KB with every earlier output counted
   as memUsage() plus getBusSize(); an output that fails becomes a placeholder. Driver buffers per output (bus_wrapper.h memUsage / getDataSize):
   ESP32 RMT 2x / 100+2x, I2S 1x / 100+4x; ESP8266 UART 1x / 1x, GPIO3 DMA 5x / 5x. SZ_BUS approximates sizeof(BusDigital). */
export function ledMemory(
  c: Pick<Controller, 'outs'>,
  s: Pick<Settings, 'rgbw'>,
  bd: Board,
): LedMemory {
  const ch = s.rgbw ? 4 : 3,
    lim = bd.mem * 1024,
    i2sIdx = (j: number) => !!bd.i2s && j >= bd.rmt;
  const nI2s = c.outs.filter((_, j) => i2sIdx(j)).length,
    par = bd.par ? nI2s > 0 : nI2s > 1;
  let dma = 0;
  c.outs.forEach((o, j) => {
    if (i2sIdx(j)) dma = Math.max(dma, 3 * o.len * ch * (par ? 8 : 1));
  });
  let used = 0,
    ui = 0,
    fail = -1,
    dmaSoFar = 0,
    peak = 0;
  c.outs.forEach((o, j) => {
    const n = o.len + o.skip;
    const px = n * ch,
      e8 = bd.mem === 8,
      dmaPin = e8 && !!bd.dma && j === 0,
      i2 = i2sIdx(j);
    const drv = e8 ? (dmaPin ? px * 5 : px) : i2 ? px : px * 2;
    const data = e8 ? (dmaPin ? px * 5 : px) : i2 ? 100 + px * 4 : 100 + px * 2;
    const uiDrv = e8 ? (dmaPin ? px * 5 : px) : i2 ? px : px * 2;
    const memU = 8 * n + SZ_BUS + drv;
    if (i2sIdx(j)) dmaSoFar = Math.max(dmaSoFar, 3 * o.len * ch * (par ? 8 : 1));
    const chk = used + memU + dmaSoFar,
      bad = chk > lim + 1024;
    if (!bad) peak = Math.max(peak, chk);
    else if (fail < 0) {
      fail = j;
      peak = Math.max(peak, chk);
    }
    used += memU + (bad ? 16 : SZ_BUS + data);
    ui += 8 * n + uiDrv;
  });
  return {
    uiKB: (ui + dma) / 1024,
    bootKB: peak / 1024,
    dmaKB: dma / 1024,
    fail,
    overUI: ui + dma > lim,
    i2sOuts: nI2s,
  };
}
