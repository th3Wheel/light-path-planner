# Light path planner: project workflow guide

Scope: this repository, `th3Wheel/light-path-planner` (private). The app is currently one file, `index.html`, at the repo root.
Purpose: find the current project authorities before planning, implementing, verifying or reviewing.
This guide grants no permission to run commands, publish, commit or push.

## What the project is

A browser tool for planning light strands on a house from photos. The user traces runs on
photos, sets a scale, and the tool orders the runs to keep unlit jumper wire short, places
power feeds, sizes supplies, and produces WLED segment numbering and JSON. It is published as
a single self-contained claude.ai page (see [ADR-0001](decisions/0001-single-file-page-built-from-typescript.md)).

### Codebase map (observed 2026-12-11)

All code is inline in `index.html`. Find areas by function name; line numbers drift.

| Area | Where (function or section) | Notes |
|---|---|---|
| Styling | `<style>` blocks in `<head>` and per section | Dark only, Tokyo Night palette |
| Storage | `idb`, `save`, `flush`, `listProjects` | IndexedDB, plus the user's Claude account through `window.claude.use("db"/"user"/"assets")` |
| Input validation | `normProject`, `normView`, `normSettings` | Every project from storage, the account or an imported file is rebuilt from checked values |
| Calculations | `compute`, `BOARDS`, `ledMemory`, `segJson` | Lengths, LED numbering, outputs, power, LED memory, WLED limits ([ADR-0002](decisions/0002-target-wled-16-0-1.md)) |
| Routing | `optimize` | Exact search up to 12 runs per photo; heuristic above that |
| Canvas and touch | `overlay`, `draw`, `hit`, pointer handlers, `tap` | |
| Claude suggestions | `suggest` | Model output is clamped and validated before it becomes runs |
| History | `snap`, `mutate`, `undo`, `redo` | JSON snapshots, capped at 100 |
| Photos | `importFiles`, `loadImage` | Photos downscaled to 2,000 px and stored as JPEG |
| Panels | `panelPlan`, `panelPower`, `panelWled`, `panelGear` | HTML from template strings; user text escaped with `esc` |
| Panel events and re-render | change and click handlers on `#panel`, `render`, `renderSoon`, `flushPanel` | Re-renders run on the next tick with focus and selection restored; after a tap or click in the panel they wait until the tap finishes and focus leaves panel fields, so input isn't lost. The committed field shows its stored value at once |
| Import, export, startup | `importJson`, `exportJson`, `exportPng`, `openProject`, boot | Downloads use `window.claude.use("downloads")` |

Trust boundaries: uploaded photos (`importFiles`), imported project files, account data, IndexedDB contents, Claude responses and typed input.

## Sources

| Concern | Read when | Source |
|---|---|---|
| Instructions | Every task | [CLAUDE.md](../CLAUDE.md) |
| Standards | Any code change | [Standards](#standards) below |
| Decisions | Interfaces, build, WLED behavior, test approach | [decisions/](decisions/) |
| Vocabulary | Naming, UI text, reviews | [glossary.md](glossary.md) |
| Requirements and tracker | Planning, issue or PR work | GitHub Issues in `th3Wheel/light-path-planner` |
| Checks | Verification | None yet; planned by [ADR-0003](decisions/0003-vitest-and-playwright.md) |
| WLED behavior | Anything that produces WLED settings or JSON | WLED source at tag `v16.0.1`: `wled00/const.h`, `FX.h`, `FX_fcn.cpp`, `bus_manager.cpp`, `bus_wrapper.h`, `json.cpp`, `wled.cpp`, `data/settings_leds.htm` ([ADR-0002](decisions/0002-target-wled-16-0-1.md)); kno.wled.ge for user-facing docs |
| Environment | Building or running locally | Gap until the repo and build exist |

## Standards

| ID | Rule | Disposition |
|---|---|---|
| LPP-STD-001 | Source is strict TypeScript, checked by ESLint (typescript-eslint inside the ESLint config; no plugins that need their own config files) and formatted by Prettier; the build emits one self-contained `index.html` | Accepted ([ADR-0001](decisions/0001-single-file-page-built-from-typescript.md)); current code does not comply until the conversion |
| LPP-STD-002 | Pure logic has Vitest unit or property tests; key journeys have Playwright E2E tests with stable test IDs, including a phone-size touch run | Accepted ([ADR-0003](decisions/0003-vitest-and-playwright.md)); no tests exist yet |
| LPP-STD-003 | WLED limits and settings advice cite the WLED source tag they were checked against | Accepted ([ADR-0002](decisions/0002-target-wled-16-0-1.md)) |

Proposed rules (not active until accepted):

- Untrusted input passes through the `norm*` functions before use, and strings reach HTML only through `esc` or `textContent`.
- No silent `catch(e){}`: failures are shown to the user or deliberately ignored with a stated reason.
- No personal house photos or exported user projects in the repo; fixtures use the generated sample house.

## Verification

Gap: no executable checks exist yet (ADR-0003 plans them).

Proposed interim practice, until ADR-0003 is implemented:

- Drive the page with scripted headless Chrome at desktop size and at 390×844 with touch, and record each script and its result in the task report.
- Check WLED-facing output against the source tag in ADR-0002.

Gap: paths that need the claude.ai host (`window.claude.use` for `db`, `user`, `assets`, `downloads` and `sample`) don't run outside claude.ai. There, the page falls back to IndexedDB only, with no downloads and no Claude suggestions. Verifying those paths needs the published page or a mock of the host API; no procedure exists yet.

## Work and collaboration

These apply as the user's standing instructions. The authoritative versions are the user's saved instructions in Claude, outside this repository; if they change, those win and this list must be updated:

- Requirements and problems go in GitHub Issues. When a problem is found, create an issue if none exists; propose a fix plan if it is in scope, otherwise leave it on the backlog. Don't post explanatory comments.
- Commit messages follow Conventional Commits. PRs are stacked. Agents use git worktrees for package work.
- Anything an agent writes is reviewed twice by other agents in separate sessions before it counts as valid.
- Every change needs a way to undo it.
- No MAC addresses or real network data (including device and host names) in public repos.
- Software is installed through a package manager or a signed installer, not piped scripts.

Publishing a new version of the claude.ai page, committing, pushing and opening PRs each need the user's authorization for that task.

## Environment

Not established. There is no build or tooling yet: `index.html` is published as is. The Node
package manager and build tool are pending. When they exist, record the setup steps, the command
catalog (`package.json` scripts, run from the repo root), and worktree cleanup here.

## Workflow

Agent-engineering skills are the default for matching development tasks. Task limits and the rules above still apply.

| Requested outcome | Skill |
|---|---|
| Project setup or refresh | `setup-project` |
| Plan only | `plan-change` |
| Full implementation workflow | `deliver-change` |
| Implement an accepted slice only | `implement-change` |
| Verify only | `verify-change` |
| Analyze a change | `review-change` |
| Review a GitHub PR | `review-pr` (report-only unless feedback is authorized) |
| Correct review findings | `remediate-findings` |
| Authorized commit, push or draft PR | `publish-change` |

## Adoption record

Approach: Adopt our recommended baseline (selected by the user, 2026-12-11).
Workflow selection: Default for matching tasks (selected by the user, 2026-12-11).

| Practice | Disposition | Source or decision | Scope and rationale |
|---|---|---|---|
| Project home: private GitHub repo `th3Wheel/light-path-planner` | Accepted | User choice, 2026-12-11; created 2026-12-12 | Lets the standing commit, PR, worktree and issue conventions apply |
| Strongly typed code and a respected linter, everywhere | Established | User's standing instruction (saved in Claude, outside the repo) | Governs the build and tooling choices below |
| ESLint with no extra plugins that need their own config files; Prettier alongside ESLint | Established | User's standing instruction | Governs LPP-STD-001's tooling |
| TypeScript + ESLint + Prettier, one-file build | Accepted | [ADR-0001](decisions/0001-single-file-page-built-from-typescript.md) | The mechanism that meets the rules above while keeping single-page publishing |
| Vitest + Playwright with stable test IDs, journeys and a phone touch run | Accepted | [ADR-0003](decisions/0003-vitest-and-playwright.md) | User's choice included the journey list and touch run; recent defects were in pure logic and touch interaction |
| WLED 16.0.1 as the target | Accepted | User approved targeting 16.0.1, 2026-12-11; [ADR-0002](decisions/0002-target-wled-16-0-1.md) | Current release, limits checked in source |
| Decision records and glossary | Accepted | User choice, 2026-12-11 | [decisions/](decisions/), [glossary.md](glossary.md) |
| Two independent agent reviews | Established | User's standing instruction (saved in Claude, outside the repo) | All agent-written work |
| Conventional Commits, stacked PRs, worktrees | Established | User's standing instructions | Applies to all repo work |
| Issues for problems, no explanatory comments | Established | User's standing instruction | Applies to all repo work |
| Undo for every change | Established | User's standing instruction | Requirement for all changes |
| Undo mechanism: git history for source and docs; the published page's version history for the live page | Accepted | Setup, 2026-12-11; repo created 2026-12-12 | Both kept |
| Installs through a package manager or signed installer | Established | User's standing instruction | Governs the pending package-manager and build-tool choice |
| No MAC addresses or real network data in public repos | Established | User's standing instruction | The repo is private; still applies to anything made public |
| Test identity: stable IDs, separate from acceptance-criterion IDs | Established | Shared workflow contract | Applies to all E2E and material regression tests |
| Test ID catalog and duplicate/missing check | Proposed | No adoption decision | Mechanism to add with the ADR-0003 test setup |
| Interim scripted headless-browser verification | Proposed | No adoption decision | See [Verification](#verification); until ADR-0003 is implemented |
| Input normalization rule | Proposed | No adoption decision | Matches current code; would make it a review check |
| No silent catches | Proposed | No adoption decision | 13 empty catch blocks observed: 11 in storage and startup, plus one each in `render` and `exportJson` |
| No personal photos or user projects in the repo | Proposed | No adoption decision | Photos of a home are personal data |

## Pending

| Choice | Blocks |
|---|---|
| Build tool for the one-file bundle and the Node package manager (installed through a package manager or signed installer) | The TypeScript conversion and test setup |
