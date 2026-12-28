# Test Results

Record only commands actually executed and outputs actually observed. Never fabricate results.

**Current status (2026-12-27):** Phase 2 (Wave 2) is **COMPLETE** and reported; Phase 3 is NOT AUTHORIZED. Phase 2 Tasks 5-13 are implemented and committed on `phase-2` (Tasks 5-12: `cec6f45`, `8c3063c`, `592b7f2`, `403888f`, `85f0b7e`, `24d0a38`, `f0b0b10`, `9e1e91d`; review fixes `cfd0599`; completion docs/state `dbcfa5f`; CI log-parser fix `d573df0`; plus the final CI-evidence state reconciliation commit). The local Phase 2 verification gate PASSED from clean install: 137 Node tests pass, 124 Python tests pass (120 at the initial post-review gate; 124 after the CI log-parser TDD fix), two preview builds are identical (44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`), archive allowlist verified, `git diff --check` clean. Fresh whole-branch review found no Critical issues and 3 Important issues, all fixed with TDD regression tests. Observed Phase 2 GitHub Actions/BDS runs `52141860593` (`phase-2`) and `52141866493` (`main`) on code-complete commit `d573df0` **passed**, with the CI artifact matching the preview SHA-256 and `bds.log` showing the Phase 2 marker/discovery. Android Checkpoint 1 (end of Phase 2) is **PENDING** awaiting the developer's explicit playtest report; Checkpoints 2-4 are NOT REACHED / PENDING.

**Phase 3 status (2026-12-28):** implemented on `phase-3`. Fresh whole-branch review found **no Critical and 6 Important** findings; all 6 were fixed in one TDD pass. Post-review local gate: **186 Node tests pass**, **132 Python tests pass**, deterministic preview **72086 bytes** SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`. Post-review CI passed on `phase-3` run `52212254966` and `main` run `52212260426`; the `phase-3` artifact SHA-256 matched and BDS showed the Phase 3 marker with registry `221 colour verified, 1286 color_unverified`. Checkpoint 2 is **PENDING**. See the Phase 3 gate log below.

## Phase 3 automated test / gate log

| Date (UTC) | Phase/Task | Command | Result | Evidence / Notes |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Phase 3 colour math/palette/gradient/dither/similarity/AO/remap/Shape Lock | `npm run typecheck`; `npm run build:test`; `node --test` | PASS | **181 tests, 181 pass, 0 fail** |
| 2026-12-28 | Phase 3 palette compiler/build validation | `python3 -m pytest -q` | PASS | **131 passed** (includes palette compiler/provenance and build palette validation) |
| 2026-12-28 | Phase 3 palette reconstruction | Node script comparing `createPaletteColorSource().get(id).srgb` to `data/palette/source_measurements.json` | PASS | 221 records, **0 mismatches** |
| 2026-12-28 | Phase 3 preview build (run 1) | `python3 build_pack.py` | PASS | **71530 bytes**, SHA-256 `b53ae17afe1148fb168db6c13eea96b62e88bc2b4b787f7b14ae4bd537253c9f`; `Palette: 221 verified entries (target 500, shortfall 279) schema=1 sha256=c7f6ff8c…a81b71` |
| 2026-12-28 | Phase 3 preview build (run 2) | `python3 build_pack.py` | PASS | Byte-identical to run 1 (`cmp` clean); deterministic |
| 2026-12-28 | Phase 3 engine blockMap | `node --test tests/unit/engine.test.mjs` | PASS | Mixed per-position fills, uniform fallback, invalid key/id/bounds/unavailable rejection before mutation, cancellation and setBlock failure rollback, undo snapshot pointer |
| 2026-12-28 | Phase 3 fresh-review TDD fixes | `npm run typecheck`; `npm test`; `python3 -m pytest`; `python3 build_pack.py` twice | PASS | 6 Important fixed: modal values mapped by control ordinal (pure `src/core/formValues.ts`); player context revalidated after nested colour modal; gradient longest-axis distribution; `blockMap` cannot bypass feature/colour gating without per-ID `blockRecords`; palette `--check` no longer writes and compares declaration too; repository palette test uses non-mutating check. Post-fix: **186 Node pass / 0 fail**, **132 Python passed**, two identical preview builds **72086 bytes** SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`; CI rerun pending. |
| 2026-12-28 | Phase 3 CI/BDS | GitHub Actions `Bedrock CI` | PASS | Observed run [52210782696](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52210782696) on `phase-3` at commit `c6033e7` via `gh run watch --exit-status`: job `161453948689` passed all steps in 42s. Downloaded artifact `prismsculpt-preview-artifacts`: `dist/PrismSculpt.mcaddon` SHA-256 `b53ae17afe1148fb168db6c13eea96b62e88bc2b4b787f7b14ae4bd537253c9f` (matches local); `bds.log` shows BDS `1.26.71.1`, `Pack Stack - [00] PrismSculpt BP` version `0.1.0`, `Server started.`, `PrismSculpt: initialized phase=3 preview`, `Discovery: done (1507/1507 processed) | added 1507, updated 0, unchanged 0, unavailable 0, errors 0`, `Registry: 1507 total, 1507 available, 221 colour verified, 1286 color_unverified`; `inspect_bds_logs.py --expect "PrismSculpt: initialized phase=3 preview"` PASS. Non-blocking Node 20 deprecation annotation for actions v4/v5. |
| 2026-12-28 | Phase 3 post-review CI/BDS | GitHub Actions `Bedrock CI` | PASS | Observed runs [52212254966](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212254966) (`phase-3`, 45s, job `161458656454`) and [52212260426](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212260426) (`main`) on commit `fb3c2f7` via `gh run watch --exit-status`. Downloaded `phase-3` artifact: `dist/PrismSculpt.mcaddon` SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f` (matches local 72086-byte build); `bds.log` shows BDS `1.26.71.1`, `Pack Stack - [00] PrismSculpt BP` version `0.1.0`, `Server started.`, `PrismSculpt: initialized phase=3 preview`, discovery `1507/1507 ... errors 0`, registry `1507 total, 1507 available, 221 colour verified, 1286 color_unverified`; `inspect_bds_logs.py` PASS. |

## Phase 2 automated test / gate log

| Date (UTC) | Phase/Task | Command | Result | Evidence / Notes |
| --- | --- | --- | --- | --- |
| 2026-12-27 | Phase 2 Tasks 5-12 | per-task gates (`npm run typecheck`, `npm run test:node`, `python3 -m pytest -q`) | PASS | Each task's gate recorded in `.superpowers/sdd/PLAN/progress.md`; Task 12 `task-done` succeeded with typecheck + Node 133 pass + pytest 120 pass |
| 2026-12-27 | Task 13 review fixes (TDD) | `npm run typecheck && npm run test:node` | RED then PASS | Regression tests written first and observed failing: history guard `fill_in_progress` (failed before guard), `previewHistory`/`createHistoryJobGenerator` missing, controller scheduled Undo/Redo status and stale-context revalidation, runtime-wiring forbidding direct `engine.undo`/`engine.redo`; after implementation Node tests **137 pass / 0 fail** |
| 2026-12-27 | Task 13 gate | `npm ci --no-audit --no-fund` | PASS | Clean install from `package-lock.json`: added 7 packages; npm printed non-blocking install-scripts warning for esbuild postinstall; build/test still passed |
| 2026-12-27 | Task 13 gate | `python3 -m pip install -r requirements-dev.txt` | PASS | `pytest==9.2.0` and dependencies already satisfied |
| 2026-12-27 | Task 13 gate | `npm run typecheck` | PASS | `tsc --noEmit` exit 0 |
| 2026-12-27 | Task 13 gate | `npm run build:test` | PASS | `tsc -p tsconfig.test.json` exit 0 |
| 2026-12-27 | Task 13 gate | `node --test` | PASS | tests 137, pass 137, fail 0, duration_ms 4746.514165 |
| 2026-12-27 | Task 13 gate | `python3 -m pytest -q` | PASS | **120 passed in 2.77s** |
| 2026-12-27 | Task 13 gate | `python3 build_pack.py --mode preview` (run 1) | PASS | 44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`; prints `Palette: not configured (Phase 3 work) (entries: 0)` |
| 2026-12-27 | Task 13 gate | `python3 build_pack.py --mode preview` (run 2) | PASS | Identical 44780 bytes and SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`; deterministic |
| 2026-12-27 | Task 13 gate | Archive inspection (`zipfile.testzip()`, allowlist, bundle checks) | PASS | `testzip()` None; exactly 5 allowlisted entries; bundle 166706 bytes contains `PrismSculpt: initialized phase=2 preview`, `PrismSculptController`, `TransactionEngine`, `BlockLibrary`; no sourceMappingURL |
| 2026-12-27 | Task 13 gate | `python3 build_pack.py --mode release` | PASS (expected failure) | Exit 1; `Release mode is unavailable in Phase 2 preview: palette/release requirements are not configured yet (Phase 3 work). Use --mode preview.` |
| 2026-12-27 | Task 13 gate | `git diff --check` | PASS | Exit 0, no output |
| 2026-12-27 | CI BDS log-parser fix (TDD) | `python3 -m pytest -q tests/python/test_bds_logs.py -k "zero_error_count or nonzero_error_count"` | RED then PASS | Regression tests added first for informational `errors 0` / `0 errors` lines (3 parameterized cases failed before the fix); nonzero `errors 2` still required to fail; after `ZERO_ERROR_COUNT_RE` fix, 4 selected tests pass and the real failed-run `bds.log` passed `inspect_bds_logs.py --expect "PrismSculpt: initialized phase=2 preview"` |
| 2026-12-27 | Final local gate after CI log-parser fix | `npm ci --no-audit --no-fund`; `python3 -m pip install -r requirements-dev.txt`; `npm run typecheck`; `npm run build:test`; `node --test`; `python3 -m pytest -q`; two preview builds; archive inspection; release-mode failure; `git diff --check` | PASS | `node --test` 137 tests / 137 pass / 0 fail (`duration_ms 4189.321457`); `python3 -m pytest -q` **124 passed in 3.05s**; both preview builds 44780 bytes SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`; archive `testzip()` None, 5 allowlisted entries, bundle 166706 bytes with Phase 2 marker/symbols/no sourcemap; release mode exit 1 with clear Phase 3 message; `git diff --check` clean. Log: `.superpowers/sdd/PLAN/task-13-final-gate.log` |

## Phase 2 artifact verification (2026-12-27, final clean gate)

- **Path:** `dist/PrismSculpt.mcaddon`
- **Size:** 44780 bytes
- **SHA-256:** `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`
- **Reopened archive:** `zipfile.testzip()` returned `None`; exact entries (5):
  - `PrismSculpt_BP/manifest.json` (1002 bytes uncompressed)
  - `PrismSculpt_BP/pack_icon.png` (5830 bytes)
  - `PrismSculpt_BP/scripts/main.js` (166706 bytes)
  - `PrismSculpt_RP/manifest.json` (478 bytes)
  - `PrismSculpt_RP/pack_icon.png` (5830 bytes)
- **Deterministic metadata on all entries:** `date_time=(1980, 1, 1, 0, 0, 0)`, method 8 (deflate), `create_system=3`.
- **Forbidden entries check:** none (exact 5-entry allowlist only).
- **Separate packs:** `dist/PrismSculpt_BP.mcpack` (38361 bytes, `7ef626a3b4dfd008adff02dab4973fb4281fbeadb08ab4b90d714bf6de7ab763`), `dist/PrismSculpt_RP.mcpack` (6291 bytes, `484db4dabe9ae8a460d426c12b016558314e4042b966ac23cec3e1ddcbff24a0`), with matching `.sha256` sidecars.
- **`dist/build-metadata.json`:** product `PrismSculpt`, namespace `prismsculpt`, mode `preview`, packVersion `[0, 1, 0]`, moduleVersion `[1, 0, 0]`, apiVersions server/serverUi `2.0.0`, minEngineVersion `[1, 21, 90]`, palette `{configured: false, entries: 0}`, artifacts as above.
- **Bundled script:** ESM bundle from `src/main.ts` via local esbuild 0.28.2; external imports `@minecraft/server` and `@minecraft/server-ui`; contains constant boot marker `PrismSculpt: initialized phase=2 preview` and runtime symbols (`PrismSculptController`, `TransactionEngine`, `BlockLibrary`); no source map and no test imports.
- **Descriptions:** BP `PrismSculpt behavior pack - Phase 2 preview.` / RP `PrismSculpt resource pack - Phase 2 preview.`; fixed UUIDs unchanged; pack version stays `[0, 1, 0]`.
- **Local BDS execution:** NOT RUN on Termux/Android; BDS smoke is exercised only by GitHub Actions on `ubuntu-latest`.

## Phase 2 CI / BDS run log

Observed via `gh run list` / `gh run watch <RUN_ID> --exit-status` and artifact download; `gh` authenticated as `AgentNex`. No secrets are present in logs or artifacts.

| Run ID | Branch / commit | Status | Key observed details |
| --- | --- | --- | --- |
| [52141461577](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141461577) | `phase-2` / `dbcfa5f` | **failure** | Typecheck, Node tests, Python tests, preview build, and artifact upload passed; headless BDS smoke failed because the log parser treated the informational `[Scripting] [PrismSculpt] Discovery: done ... errors 0` line as a scripting error (false positive). Artifact still matched 44780 bytes / `5b49b00c…a4e3e62`. |
| [52141467002](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141467002) | `main` / `dbcfa5f` | **failure** | Same code and same BDS log-parser false positive on the `errors 0` discovery summary line; all preceding steps passed. |
| [52141860593](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141860593) | `phase-2` / `d573df0` | **success** | Job `161232444784` passed all steps in 37s (17:02:21Z-17:02:58Z). Downloaded `bds.log`: BDS `1.26.71.1`, `Pack Stack - [00] PrismSculpt BP (id: 7b64fe7b-d02c-47b3-9260-cd4464630abf, version: 0.1.0) @ behavior_packs/PrismSculpt_BP`, `Server started.`, `PrismSculpt: initialized phase=2 preview`, `Block discovery job 1 scheduled`, `Discovery: done (1507/1507 processed) | added 1507, updated 0, unchanged 0, unavailable 0, errors 0`, `Registry: 1507 total, 1507 available, 0 colour verified, 1507 color_unverified`; `inspect_bds_logs.py --expect "PrismSculpt: initialized phase=2 preview"` PASS. Artifact `PrismSculpt.mcaddon` 44780 bytes SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`; BP/RP mcpack hashes matched local build. |
| [52141866493](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141866493) | `main` / `d573df0` | **success** | Job `161232461740` passed all steps in 42s (17:02:25Z-17:03:07Z). Downloaded `bds.log` shows the same Phase 2 marker, discovery summary `1507/1507 processed ... errors 0`, and registry summary `1507 total, 1507 available, 0 colour verified, 1507 color_unverified`; `inspect_bds_logs.py --expect "PrismSculpt: initialized phase=2 preview"` PASS; artifact SHA-256 matched `5b49b00c…a4e3e62`. |
| [52141866493](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141866493) (annotation) | `main` / `d573df0` | non-blocking warning | Node.js 20 deprecation warning for actions v4 versions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/setup-python@v5`, `actions/upload-artifact@v4`) forced onto Node 24; does not fail the job. |

CI log-parser fix detail: commit `d573df0` added `ZERO_ERROR_COUNT_RE` in `tools/ci/inspect_bds_logs.py` to strip zero-count summary phrases (`errors 0`, `0 errors`, `errors: 0`) before matching script-error keywords; nonzero counts (e.g. `errors 2`) still fail. Covered by RED→GREEN regression tests in `tests/python/test_bds_logs.py`; pytest count moved 120 -> 124. A docs/state-only reconciliation commit follows `d573df0`; CI evidence above is for the code-complete commit.

## Fresh review record (Phase 2)

- Reviewer: fresh-context general subagent session `ses_d4842e60dffem242htKBI7TuAn`; reviewed `main..phase-2` commits `c1717ff..9e1e91d`.
- Verdict: **Needs fixes** — 0 Critical, 3 Important, 5 Minor.
- **Important fixed TDD:**
  1. Undo/redo bypassed the bounded job queue and ran synchronously in the menu handler (`src/main.ts` wired ports directly to `engine.undo/redo`). Fixed: `scheduleHistoryAction` calls `engine.previewHistory`, schedules `driveHistoryJob` (which drives `engine.createHistoryJobGenerator`) via `submitGeneratorJob`; controller reports `status: "started"` without claiming completion. Regression tests cover engine generator preview/yield/finish, controller scheduled messages, and runtime wiring forbidding direct engine calls.
  2. Undo/redo/`clearHistory` were not blocked during active fills. Fixed: `prepareHistory` and `clearHistory` return `fill_in_progress` while `activeFill !== undefined`; tests assert unchanged world/history/snapshots during active fill and normal undo after completion.
  3. Player context captured before `await showMenu` was stale for permission/dimension; `resolveContext` did not check `context.id === playerId`. Fixed: re-resolve after menu resolves, validate matching id, fresh creative check, dimension change clears selection and returns `player_context_changed` with both notices. Regression tests cover survival change, dimension change, disconnect, and mismatched id.
- **Minor deferred (non-blocking):** (1) outer generator exception escaping `submitGeneratorJob` not caught/logged; (2) discovery cap 4096 steps leaves session active in >262k descriptor edge case; (3) UI checks volume <=512 but not engine 64-per-axis snapshot cap; (4) job metadata records retained for session; (5) `showActionMenu` validates selection against original buttons length if non-string buttons skipped (unreachable internally).

## Phase 1 historical verification evidence (observed 2026-12-27, preserved)

- Local gate: `npm ci`, `python3 -m pip install -r requirements-dev.txt`, `npm run typecheck`, `npm run build:test`, `node --test` 10/10, `python3 -m pytest` 115 passed at gate (117 after CI regression fixes), preview twice 13386 bytes SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`, 5-entry allowlist, `git diff --check` clean.
- GitHub Actions/BDS: observed failures `52061252070` (relative `cwd`/binary launch path, fixed `ac8d9bd`), `52061444418`/`52061444061` (content-log console output disabled, fixed `500a0a6`); observed **PASS** [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) (`phase-1`, `500a0a6`) and [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) (`main`, `500a0a6`), 45s job, pytest 117 passed, preview SHA-256 matched, BDS `1.26.71.1` loaded `PrismSculpt BP`, printed `Server started.`, logged `[Scripting] [PrismSculpt] PrismSculpt: initialized phase=1 preview`; artifact `bds.log` inspected. Non-blocking Node 20 deprecation warning for actions v4 versions.

## Playtests

Android Checkpoints 1-4: Checkpoint 1 (end of Phase 2) is **PENDING** awaiting developer report; Checkpoints 2-4 NOT REACHED / PENDING. See `PLAYTESTS.md`. No playtest result is claimed.

## Earlier documentation and repository-setup checks (2026-12-27, non-code)

- Task 1 documentation files exist and are non-empty; cross-document consistency check passed; `git diff --check` clean.
- Public GitHub repository `https://github.com/AgentNex/Prism-Sculpt` created and configured as `origin` with explicit developer approval (D-012); `main` and `phase-1` pushed; master prompt `PrismSculpt_Prompt.md` confirmed absent from GitHub tree.
- OpenCode-MEM project `prismsculpt`: IDs 66 (architecture), 67 (Phase 1/Phase 2 handoff, updated at Phase 2 completion), 68 (pinned policy, updated with Phase 2 state/CI facts), 69 (Phase 1 CI/BDS), plus Phase 2 completion/CI records added and read back at the Phase 2 boundary.
