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
- Converting the current `index.html` is separate, scoped work. Until then the code does not
  meet LPP-STD-001.
- The build tool and package manager are still to be chosen (see the guide's Pending list).

## Alternatives considered

- JSDoc types checked by `tsc` in a single plain-JavaScript file: lighter, weaker typing.
- Keep the file as is and record an exception: no tooling cost, but goes against the standing rule.
