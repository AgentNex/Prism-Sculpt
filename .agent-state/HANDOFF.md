# Handoff

**As of:** 2026-12-28, after **Phase 3 (Wave 3) implementation, local verification, docs/reports reconciliation, and fresh review**. Read `AGENTS.md`, `PLAN.md`, and this file at the start of every session; then `CURRENT_STATE.md`, `PROGRESS.md`, `DECISIONS.md`, `TEST_RESULTS.md`, `BLOCKERS.md`, and `PLAYTESTS.md` as needed. Reconcile with OpenCode-MEM (`opencode-mem`) when available.

## Compact state

- **Product / namespace:** PrismSculpt / `prismsculpt:`
- **Packs / artifact:** `PrismSculpt_BP`, `PrismSculpt_RP` -> `dist/PrismSculpt.mcaddon`
- **Repository:** `/data/data/com.termux/files/home/PrismSculpt`, branch `phase-3`; `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git`, default branch `main`
- **Phase:** Phase 3 (Wave 3) implemented and locally verified. **Checkpoint 2 is PENDING.** Phase 4 is not started.
- **Next gate:** developer Android playtest report for Checkpoint 2, then an explicit `CONTINUE` for Phase 4.
- **Locked contract:** TypeScript strict + esbuild, Python 3 stdlib `build_pack.py`, Node.js `>=24`, `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, `min_engine_version [1, 21, 90]`, BDS `1.26.71.1`, `prismsculpt:` namespace, `PrismSculpt_BP`/`PrismSculpt_RP`, `dist/PrismSculpt.mcaddon`, stable APIs only, offline-only.

## Phase 3 completed work

- **Task 14:** `src/color/types.ts`, `srgb.ts`, `oklab.ts`, `hsv.ts` colour math with tests.
- **Task 15:** reproducible palette compiler `tools/palette/*`, config/overrides/provenance/measurements in `data/palette/*`, generated `src/color/palette_db.js` + `.d.ts`, Python tests. 221 verified entries; target 500; shortfall 279 reported.
- **Task 16:** registry-aware `src/color/palette.ts` scoring/eligibility/unique selection and palette-to-verified-source bridge.
- **Task 17:** `gradient.ts`, `dithering.ts`, `similarity.ts`, `ambientOcclusion.ts` pure modules with tests.
- **Task 18:** `remap.ts`, `shapeLock.ts`, registry integration, catalogue/colour-tool UI (`src/ui/menus.ts`, `controllers.ts`, `colorWorkflows.ts`), adapter modal/state/sampling functions, engine per-position `blockMap`.
- **Task 19:** Phase 3 preview build with palette validation/embedding, `BOOT_MARKER` Phase 3, palette metrics and registry/colour separation reports, docs updates.
- **Task 20:** full local gate, fresh whole-branch review, docs/state reconciliation, commit/push, observe CI/BDS, present Checkpoint 2 as PENDING, report, stop.

## Verification evidence (actually observed)

- `npm run typecheck`: PASS.
- `node --test`: **186 tests, 186 pass, 0 fail**.
- `python3 -m pytest`: **132 passed**.
- Two local preview builds: identical **72086 bytes**, SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`.
- Palette: 221 entries, target 500, shortfall 279; file SHA-256 `8755595529a9d64571e102b36f30d0a64e5fb4b950a1dd6a09cdb1aa6850f476`; entries SHA-256 `c7f6ff8c67e53f667476c4bf5f523638ffaf03e76c8b9e195f08596aafa81b71`; reconstructed sRGB matches `source_measurements.json` for all 221.
- Phase 3 CI/BDS: PASSED on `phase-3` runs [52210782696](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52210782696) (pre-review `c6033e7`) and [52212254966](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212254966) (review-fix `fb3c2f7`, artifact SHA-256 `6ee02a60…434f`), plus `main` run [52212260426](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212260426). BDS logs show the Phase 3 marker and registry `221 colour verified, 1286 color_unverified`.

## Playtests

- Checkpoint 1 (end of Phase 2) and Checkpoint 2 (end of Phase 3) are **PENDING**. The Checkpoint 2 in-game procedure is in `docs/TESTING.md` Section 3 and the card in `PLAYTESTS.md`. Automated tests/BDS cannot prove touch ergonomics or device performance.
- Record developer-reported pass/fail, device/Minecraft version, build SHA-256, steps and notes.

## Open blockers / limits

- No hard blockers.
- Palette shortfall 279 (honest; source-limited).
- `BlockType` in pinned 2.0.0 exposes only `id`; most discovered blocks stay metadata-unknown and `color_unverified`.
- Memory-structure size limits are not declared in pinned declarations; engine caps apply.
- No `isOp` API; creative-mode gate only.
- Deferred Phase 2 Minor findings remain recorded in `PROGRESS.md`; Phase 3 review findings are recorded with this handoff.

## Repository push, CI, and memory state

- Standing instruction (D-012): commit and push authorized changes to `origin`, keep `main` current at phase completion, use GitHub Actions CI/CD, record only observed runs, update OpenCode-MEM at milestones/phase boundaries/repo-CI fact changes, never push secrets/build/scratch/prompt guides.
- `PrismSculpt_Prompt.md` is outside Git and was never pushed.
- OpenCode-MEM project `prismsculpt`: update the architecture/handoff/policy/milestone records with Phase 3 facts at this boundary and read them back.

## Next exact action

Wait for the developer's Checkpoint 2 playtest report. Do **not** start Phase 4 without an explicit `CONTINUE`. On `CONTINUE`, execute Phase 4 (Wave 4) only per `PLAN.md`, preserving the adapter boundary, stable pins, offline contract, verification gates, and no-fabrication rules.
