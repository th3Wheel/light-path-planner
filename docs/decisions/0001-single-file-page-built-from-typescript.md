# ADR-0001: Single-file page built from TypeScript

Status: Accepted, 2026-12-11

## Context

The planner is published as a claude.ai page. It was written as one self-contained
`index.html` of untyped JavaScript, so publishing is a single file with no build. (The
publishing tool also accepts multi-file pages; a single file is a choice, not a requirement.) The user's standing rule is strongly typed code and a respected linter (TypeScript
and ESLint) everywhere, and the user pairs Prettier with ESLint. Two independent reviews found logic and state defects that typing and tests would
have made easier to catch.

## Decision

Write the source in strict TypeScript, checked by ESLint and formatted with Prettier. A build
step bundles it into the single self-contained `index.html` that is published.

## Consequences

- The published artifact stays one file; the source does not have to be.
- Converting the original `index.html` was separate, scoped work. It is done (see Update below),
  and the code meets LPP-STD-001.
- The build tool and package manager were chosen on 2026-12-15 (see Update below).

## Update, 2026-12-15

The user chose Vite with `vite-plugin-singlefile` as the build tool and pnpm as the package manager. The root
`index.html` is now the page template (markup and CSS); the source is in `src/`, and `pnpm build` emits the
single published file, `dist/index.html`. Reasons: Vitest (ADR-0003) runs on Vite, so one toolchain serves the
build and the tests, and the plugin is the standard way to inline a Vite bundle into one HTML file.

## Alternatives considered

- JSDoc types checked by `tsc` in a single plain-JavaScript file: lighter, weaker typing.
- Keep the file as is and record an exception: no tooling cost, but goes against the standing rule.
