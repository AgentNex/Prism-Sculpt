# Test Results

Record only commands actually executed and outputs actually observed. Never fabricate results.

**Current status (2026-12-27 05:20 UTC):** Phase 1 (Wave 1) is **COMPLETE**. Tasks 2-4 are implemented and committed on `phase-1` (initial commits `ae7d258`, `497ea25`, `dfe85c4`; CI-found fixes in `ac8d9bd`, `500a0a6`; local gate recorded in `5a5309e`), pushed to `origin` on `phase-1` and `main`. The local Phase 1 verification gate PASSED and `dist/PrismSculpt.mcaddon` was built and validated (13386 bytes, SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`, identical across consecutive builds). The observed GitHub Actions `Bedrock CI` run [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) on `phase-1` (commit `500a0a6`) and run [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) on `main` both **PASSED**, including the real headless BDS `1.26.71.1` smoke test with the loaded `PrismSculpt BP` and observed script log marker. Android playtests remain NOT REACHED / PENDING.

## Automated test / gate log

| Date (UTC) | Phase/Task | Command | Result | Evidence / Notes |
| --- | --- | --- | --- | --- |
| 2026-12-27 05:10Z | Task 2 | `npm run typecheck` | PASS | `tsc --noEmit` exit 0 on commit `ae7d258`; re-run in full gate below |
| 2026-12-27 05:10Z | Task 2 | `npm run build:test` + `node --test` | PASS | 10 tests, 10 pass, 0 fail; `tests/unit/config.test.mjs` imports `build/test/core/config.js`; TDD red observed before implementation |
| 2026-12-27 05:10Z | Task 3 | `python3 -m pytest` | PASS | 70 passed at commit `497ea25` (config/manifest validation, deterministic zip, addon/mcpack integrity) |
| 2026-12-27 05:10Z | Task 3 | `python3 build_pack.py --mode preview` (twice) | PASS | Both runs: 13386 bytes, SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`; BP mcpack 6967 bytes `cf0b579266eb63082045b0535e05ebeda9eb3e622e988d7df706c063ff75faf6`; RP mcpack 6291 bytes `7ff2dbe077eb918cba49184c2f10b9a8880c096ee8d540021493494d7c839a04` |
| 2026-12-27 05:10Z | Task 3 | `python3 build_pack.py --mode release` | PASS (expected failure) | Exit 1; stderr: release mode unavailable in Phase 1 preview (palette/release requirements not configured, Phase 3 work) |
| 2026-12-27 05:10Z | Task 4 | `python3 -m pytest` | PASS | 115 passed in 2.19s at commit `dfe85c4` (includes BDS log fixtures, parser, smoke-helper pure tests, fake-binary launch/timeout/exit tests; no network or real BDS launched on Termux) |
| 2026-12-27 05:10Z | Task 4 | `python3 tools/ci/inspect_bds_logs.py <fixture>` | PASS | good-startup.log and good-informational-scripting.log exit 0; bad-script-error.log exit 1 with line 3 script_error; bad-manifest-error.log exit 1 with line 2 manifest_error; bad-missing-marker.log exit 1 with missing_marker |
| 2026-12-27 05:10Z | Task 4 | `python3 tools/ci/run_bds_smoke.py --bds-version not-a-version` | PASS (expected failure) | Exit 1; stderr rejects invalid BDS version before any network access |
| 2026-12-27 05:10Z | Phase 1 gate | `npm ci --no-audit --no-fund` | PASS | Clean install from `package-lock.json`: added 7 packages; lockfile pins verified (`@minecraft/server 2.0.0`, `@minecraft/server-ui 2.0.0`, `@minecraft/vanilla-data 1.21.90`, `typescript 5.9.3`, `esbuild 0.28.2`); esbuild postinstall script warning did not prevent `esbuild --version` 0.28.2 |
| 2026-12-27 05:10Z | Phase 1 gate | `python3 -m pip install -r requirements-dev.txt` | PASS | `pytest==9.2.0` already satisfied |
| 2026-12-27 05:10Z | Phase 1 gate | `npm run typecheck` | PASS | Exit 0 |
| 2026-12-27 05:10Z | Phase 1 gate | `npm run build:test` | PASS | Exit 0; emits `build/test/core/config.js` |
| 2026-12-27 05:10Z | Phase 1 gate | `node --test` | PASS | tests 10, pass 10, fail 0, duration_ms 555.00802 |
| 2026-12-27 05:10Z | Phase 1 gate | `python3 -m pytest` | PASS | 115 passed in 1.96s |
| 2026-12-27 05:10Z | Phase 1 gate | `python3 build_pack.py --mode preview` (run 1) | PASS | 13386 bytes, SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`; prints `Palette: not configured (Phase 3 work) (entries: 0)` |
| 2026-12-27 05:10Z | Phase 1 gate | `python3 build_pack.py --mode preview` (run 2) | PASS | Identical 13386 bytes and SHA-256; deterministic |
| 2026-12-27 05:10Z | Phase 1 gate | `git diff --check` | PASS | Clean (no output, exit 0) |
| 2026-12-27 05:14Z | CI fix 1 (TDD) | `python3 -m pytest tests/python/test_bds_smoke.py -q -k relative` | RED then PASS | New regression test reproduced the CI failure (`Unable to launch BDS binary server/bedrock_server ... No such file or directory`) because relative `cwd` resolved a relative executable path; fixed by resolving server/binary/log paths before `Popen` |
| 2026-12-27 05:16Z | CI fix 2 (TDD) | `python3 -m pytest -q` after content-log changes | PASS | 117 passed in 2.68s; added `content-log-console-output-enabled=true` and copying `ContentLog*.txt` into logs dir (red observed first: missing key/missing copied file) |
| 2026-12-27 05:15Z | CI/BDS run 1 | GitHub Actions `Bedrock CI` run [52061252070](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061252070) (`main`, `5a5309e`) | FAIL (observed) | All build/test steps passed; `Run headless BDS smoke test` failed: relative `cwd` + relative binary path caused `[Errno 2] No such file or directory` when launching `bedrock_server`. Fixed in `ac8d9bd`. |
| 2026-12-27 05:15Z | CI/BDS run 2 | GitHub Actions `Bedrock CI` run [52061444418](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061444418) (`phase-1`, `ac8d9bd`) and run [52061444061](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061444061) (`main`, `ac8d9bd`) | FAIL (observed) | BDS `1.26.71.1` downloaded, extracted, launched, loaded `PrismSculpt BP`, and printed `Server started.`; failed with missing marker `PrismSculpt: initialized` because content-log console output defaults disabled. Artifact `bds.log` inspected; fixed in `500a0a6` by enabling `content-log-console-output-enabled=true` and collecting `ContentLog*.txt`. |
| 2026-12-27 05:17Z | CI/BDS run 3 (final code run) | GitHub Actions `Bedrock CI` run [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) (`phase-1`, `500a0a6`) and run [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) (`main`, `500a0a6`) | **PASS (observed)** | Job `Typecheck, tests, preview build, and BDS smoke` completed in 45s (job ID 160975955658 for phase-1); steps passed: checkout, Node 24, Python 3.12, `libcurl4`, `npm ci`, pip install, `npm run typecheck`, `npm run build:test`, `node --test`, `python -m pytest` (117 passed in 2.04s), `python build_pack.py --mode preview`, `python tools/ci/run_bds_smoke.py ... --bds-version "$BDS_VERSION"`, upload artifacts. `WATCH_EXIT=0`. Downloaded artifact: `bds.log` shows `Version: 1.26.71.1`, `Pack Stack - [00] PrismSculpt BP ... @ behavior_packs/PrismSculpt_BP`, `Server started.`, and `[Scripting] [PrismSculpt] PrismSculpt: initialized phase=1 preview`; smoke output `BDS smoke: PASS`; uploaded `dist/PrismSculpt.mcaddon` SHA-256 matched `430104a0...1d61`. Non-blocking annotation: Node.js 20 deprecation warning for `actions/checkout@v4`, `actions/setup-node@v4`, `actions/setup-python@v5`, `actions/upload-artifact@v4`. |
| - | Playtests | Android Checkpoints 1-4 | NOT REACHED / PENDING | No playtest requested; see `PLAYTESTS.md` |

## Artifact verification (2026-12-27 05:10 UTC)

- **Path:** `dist/PrismSculpt.mcaddon`
- **Size:** 13386 bytes
- **SHA-256:** `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`
- **Sidecar:** `dist/PrismSculpt.mcaddon.sha256` = `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61  PrismSculpt.mcaddon\n`
- **Reopened archive:** `zipfile.testzip()` returned `None`; exact entries (5):
  - `PrismSculpt_BP/manifest.json` (1002 bytes uncompressed)
  - `PrismSculpt_BP/pack_icon.png` (5830 bytes)
  - `PrismSculpt_BP/scripts/main.js` (886 bytes)
  - `PrismSculpt_RP/manifest.json` (478 bytes)
  - `PrismSculpt_RP/pack_icon.png` (5830 bytes)
- **Deterministic metadata on all entries:** `date_time=(1980, 1, 1, 0, 0, 0)`, method 8 (deflate), `create_system=3`.
- **Forbidden entries check:** none (no `.git`, `node_modules`, `src`, `tests`, `__pycache__`, `.env`, `README.md`, or other non-allowlisted content).
- **Separate packs:** `dist/PrismSculpt_BP.mcpack` (6967 bytes, `cf0b579266eb63082045b0535e05ebeda9eb3e622e988d7df706c063ff75faf6`), `dist/PrismSculpt_RP.mcpack` (6291 bytes, `7ff2dbe077eb918cba49184c2f10b9a8880c096ee8d540021493494d7c839a04`), with matching `.sha256` sidecars.
- **`dist/build-metadata.json`:** product `PrismSculpt`, namespace `prismsculpt`, mode `preview`, packVersion `[0, 1, 0]`, moduleVersion `[1, 0, 0]`, apiVersions server/serverUi `2.0.0`, minEngineVersion `[1, 21, 90]`, palette `{configured: false, entries: 0}`, artifacts as above.
- **Manifests:** BP/RP `format_version: 2`, header version `[0, 1, 0]`, `min_engine_version: [1, 21, 90]`; BP has data module `884eb08a-894a-4070-b2eb-23b7d5deb2e8` + script module `8af49a83-8dad-4962-a336-e83436e2183a` entry `scripts/main.js`, dependencies RP UUID `563333b9-df1f-47da-9849-b554996c05d0` version `[0, 1, 0]`, `@minecraft/server` `2.0.0`, `@minecraft/server-ui` `2.0.0`; RP has resources module `120c7bcc-b474-4995-b402-e4642084a0e5`.
- **Bundled script:** ESM bundle from `src/main.ts` via local esbuild 0.28.2; external imports `@minecraft/server` and `@minecraft/server-ui`; contains constant boot marker `PrismSculpt: initialized phase=1 preview`; no source map and no test imports.
- **Local BDS execution:** NOT RUN on Termux/Android; BDS smoke is exercised only by GitHub Actions on `ubuntu-latest`. Hermetic unit tests used fake executables and did not touch the network.

## CI / BDS run log

Observed via `gh run list` / `gh run watch <RUN_ID> --exit-status` and artifact download; `gh` authenticated as `AgentNex`. No secrets are present in logs or artifacts.

| Run ID | Branch / commit | Status | Key observed details |
| --- | --- | --- | --- |
| [52061252070](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061252070) | `main` / `5a5309e` | failure | All local-equivalent setup/test/build steps passed; BDS smoke failed at launch with `[Errno 2] No such file or directory` for relative `build/bds/server/bedrock_server`; fixed in `ac8d9bd`. |
| [52061444418](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061444418) | `phase-1` / `ac8d9bd` | failure | BDS `1.26.71.1` booted, loaded `PrismSculpt BP`, printed `Server started.`; failed only on missing marker because script console output was not routed to stdout; fixed in `500a0a6`. |
| [52061444061](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061444061) | `main` / `ac8d9bd` | failure | Same job result as `phase-1` run above. |
| [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) | `phase-1` / `500a0a6` | **success** | 45s job; `python -m pytest` 117 passed; preview build SHA-256 `430104a0...1d61`; BDS smoke `PASS`; artifact `bds.log` shows BDS `1.26.71.1`, `Pack Stack - [00] PrismSculpt BP`, `Server started.`, and `[Scripting] [PrismSculpt] PrismSculpt: initialized phase=1 preview`; artifact `dist/PrismSculpt.mcaddon` is 13386 bytes with matching SHA-256. |
| [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) | `main` / `500a0a6` | **success** | Same code commit and step set as phase-1 run above. |

- **Workflow:** `.github/workflows/bedrock-ci.yml`; triggers `push` and `pull_request`; `permissions: contents: read`; job timeout 20 min; env `BDS_VERSION: "1.26.71.1"`; no secrets referenced.
- **BDS source:** official link endpoint `https://net-secondary.web.minecraft-services.net/api/v1.0/download/links` resolved at runtime to `https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip`; no BDS binary committed.
- **State-only follow-up commits:** pushing this documentation/state update will trigger an additional workflow run on the same workflow; code verification evidence remains run `52061685860` at commit `500a0a6`.

## Earlier documentation and repository-setup checks (2026-12-27, non-code)

- Task 1 documentation files (15) exist and are non-empty; cross-document consistency check passed; `git diff --check` clean.
- Architecture amendment docs sync passed text-consistency checks; `docs/DATA_SCHEMAS.md` and `docs/TESTING.md` created; docs-only, no code/build/test files added.
- Public GitHub repository `https://github.com/AgentNex/Prism-Sculpt` created and configured as `origin` with explicit developer approval (D-012); `main` and `phase-1` pushed; default branch `main`; master prompt `PrismSculpt_Prompt.md` confirmed absent from GitHub tree.
- OpenCode-MEM project `prismsculpt`: IDs 66 (architecture/runtime-block-registry separation), 67 (Phase 1 handoff, updated at Phase 1 completion), 68 (pinned repository/push/CI policy), and 69 (Phase 1 CI/BDS verification and fixes) saved/updated and read back.

These earlier checks were documentation/remote-setup checks only and are not code/build/CI/playtest results.
