# Test Results

Record only commands actually executed and outputs actually observed. Never fabricate results.

**Current status (2026-12-27):** Phase 2 (Wave 2) is **COMPLETE** and reported; Phase 3 is NOT AUTHORIZED. Phase 2 Tasks 5-13 are implemented and committed on `phase-2` (commits `cec6f45`, `8c3063c`, `592b7f2`, `403888f`, `85f0b7e`, `24d0a38`, `f0b0b10`, `9e1e91d`, plus the TDD review-fix and Phase 2 completion docs/state commits). The local Phase 2 clean-state verification gate PASSED: 137 Node tests pass, 120 Python tests pass, two preview builds are identical (44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`), archive allowlist verified, `git diff --check` clean. Fresh whole-branch review found no Critical issues and 3 Important issues, all fixed with TDD regression tests. Phase 2 GitHub Actions/BDS run IDs and observed status are recorded below once observed. Android Checkpoint 1 (end of Phase 2) is **PENDING** awaiting the developer's explicit playtest report; Checkpoints 2-4 are NOT REACHED / PENDING.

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
| pending | `phase-2` / Phase 2 completion commit | pending observation | Filled in only after observing real run via `gh run list`/`gh run watch` |
| pending | `main` / Phase 2 completion commit | pending observation | Filled in only after observing real run via `gh run list`/`gh run watch` |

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
- OpenCode-MEM project `prismsculpt`: IDs 66 (architecture), 67 (handoff), 68 (pinned policy), 69 (Phase 1 CI/BDS) maintained and read back; Phase 2 completion/handoff records added at Phase 2 completion.
