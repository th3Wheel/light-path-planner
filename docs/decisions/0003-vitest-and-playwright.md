# ADR-0003: Vitest and Playwright

Status: Accepted, 2026-12-11

## Context

The project has no repeatable tests. Checks so far were one-off headless-browser scripts
outside the project, plus agent reviews. Recent defects were in pure logic (LED numbering,
power limits, routing inputs) and in touch interaction on phones.

## Decision

- Vitest unit and property tests cover the pure logic: routing, lengths and LED numbering, outputs and power, input validation, segment JSON.
- Playwright E2E tests cover key journeys: add a photo, set the scale, trace and order runs, import and export, and WLED output. The suite includes a phone-size touch run.
- E2E and material regression tests carry stable test IDs, separate from acceptance-criterion IDs, and are never reused.

## Consequences

- Test setup waits for the TypeScript conversion and build tool choice (ADR-0001).
- Pure logic should be separated from DOM code so Vitest can import it.

## Alternatives considered

- Playwright only: simpler, but logic bugs are slower to pin down.
- Defer: leaves verification as an open gap.
