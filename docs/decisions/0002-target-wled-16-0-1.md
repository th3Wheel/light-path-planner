# ADR-0002: Target WLED 16.0.1

Status: Accepted, 2026-12-11

## Context

The planner produces WLED settings advice and segment JSON. The first version targeted no
particular release. WLED 16.0.1 is the current release (a maintenance release after 16.0.0).

## Decision

WLED-facing behavior targets WLED 16.0.1. Limits are taken from the source at tag `v16.0.1`
and cited, not recalled:

- Segments per build (`FX.h` `MAX_NUM_SEGMENTS`): 16 on ESP8266; 32 on ESP32-S2 even with PSRAM; 32 on ESP32 and ESP32-S3, or 64 on their PSRAM firmware builds.
- LEDs per output: 2,048 (`const.h` `MAX_LEDS_PER_BUS`).
- LED buffer memory per board (`const.h` `MAX_LED_MEMORY`), checked two ways: the settings page estimate (`data/settings_leds.htm` `getMem()`), and the stricter boot check (`FX_fcn.cpp` `finalizeInit`), which counts each earlier output as `memUsage()` plus `getBusSize()` and turns an output that doesn't fit into a placeholder. Driver buffers differ by driver (`bus_wrapper.h`): RMT 2× then 100 B + 2×; I2S 1× then 100 B + 4×; ESP8266 UART 1× then 1×; GPIO3 DMA 5× then 5×. After an output fails, only a small placeholder is added. The planner uses the stricter of the two checks.
- ESP8266 output on GPIO3 uses DMA with five times the driver buffer (`bus_wrapper.h`).
- I2S outputs share one DMA buffer, eight times larger when parallel: always on S3, and on ESP32 and S2 only with two or more I2S outputs. WLED's LED preferences switch those outputs to the I2S driver automatically; it can be checked under Advanced settings (`FX_fcn.cpp`, `settings_leds.htm`).
- Digital outputs per board (`const.h`): 3 on ESP8266 (fixed); on ESP32-family boards, RMT plus I2S channels (on the S3 the parallel channels are LCD). Each output's driver defaults to RMT; once the RMT channels are used up, the LED preferences page switches further outputs to I2S (`settings_leds.htm`).
- Skipped LEDs sit before an output's numbering (`bus_manager.cpp`).
- Per-LED current: 255 selects the WS2815 model (`bus_manager.cpp`) and 0 turns limiting off for that output, so real values are 1 to 254 mA. The limiter's per-output and global inputs accept 250 to 65,000 mA while the limiter is on (`settings_leds.htm` input bounds).
- Segment JSON: `{id, stop: 0}` deletes a segment; ids at or above the build's limit are ignored (`json.cpp`).
- At boot WLED rebuilds segments: one per output with auto segments on, otherwise one full-length segment. Custom segments like the planner's return only through a boot preset (`wled.cpp`, `FX_fcn.cpp`).

## Consequences

- When WLED releases a new version, recheck these limits against its source before changing the target.
- The WLED tab states the target version.

## Alternatives considered

- No pinned version: rejected after limits were found to be wrong or unchecked.
