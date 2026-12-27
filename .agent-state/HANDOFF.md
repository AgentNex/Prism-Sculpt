# Handoff

**As of:** 2026-12-27, after Phase 1 Task 1 (commit on branch `phase-1`). Read `AGENTS.md`, `PLAN.md`, and this file at the start of every session; then `CURRENT_STATE.md`, `PROGRESS.md`, `DECISIONS.md`, `TEST_RESULTS.md`, `BLOCKERS.md`, and `PLAYTESTS.md` as needed. Reconcile with OpenCode-MEM (`opencode-mem`) when available.

## Compact state

- **Product / namespace:** PrismSculpt / `prismsculpt:`
- **Packs / artifact:** `PrismSculpt_BP`, `PrismSculpt_RP` -> `dist/PrismSculpt.mcaddon` (plus optional `.mcpack` files)
- **Repository:** `/data/data/com.termux/files/home/PrismSculpt`, branch `phase-1`, base commit `9a7d63a`; no Git remote configured
- **Phase:** Phase 1 (Wave 1) **IN PROGRESS**; authorized wave = Wave 1 only; Phase 2 NOT AUTHORIZED
- **Next gate:** complete Phase 1 local verification; resume point = end of Task 4
- **Next task:** **Task 2** - TypeScript/Node scaffold, strict compiler config, adapter boundary, and first real Node test
- **Locked contract:** TypeScript strict + esbuild, Python 3 stdlib `build_pack.py`, Node.js LTS (`>=24`) + npm only, `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, dev pins `typescript@5.9.3`, `esbuild@0.28.2`, `@minecraft/vanilla-data@1.21.90`, `pytest==9.2.0`, `min_engine_version [1, 21, 90]`, BDS `1.26.71.1`, preview default (`--mode release` fails in Phase 1), palette deferred to Phase 3
- **Framework/plan files:** `PLAN.md` and `assets/pack_icon.png` are controller/base-commit files - do not modify either during Phase 1 tasks.

## Files added by Task 1

- `AGENTS.md`
- `KICKOFF_PROMPT.md`
- `README.md`
- `docs/ARCHITECTURE.md`
- `docs/API_COMPATIBILITY.md`
- `docs/ANDROID_INSTALL.md`
- `docs/TOOL_REFERENCE.md`
- `.agent-state/CURRENT_STATE.md`
- `.agent-state/DECISIONS.md`
- `.agent-state/PROGRESS.md`
- `.agent-state/TEST_RESULTS.md`
- `.agent-state/BLOCKERS.md`
- `.agent-state/PLAYTESTS.md`
- `.agent-state/HANDOFF.md`
- `.gitignore`

Unchanged base files: `PLAN.md`, `assets/pack_icon.png`. No source, build, test, config, or workflow files exist yet.

## Honest status (no unverified claims)

- **Tests/build:** no automated tests or gates have run yet; no `dist/PrismSculpt.mcaddon` built yet. Task 1 checks were documentation-only (file existence/content/consistency and `git diff --check`; see `TEST_RESULTS.md`).
- **CI:** **no CI yet and no CI run.** `.github/workflows/bedrock-ci.yml` will be created in Task 4. No Git remote is configured, so actual GitHub Actions/BDS execution is blocked (B-001 in `BLOCKERS.md`) and requires developer approval to create/configure a remote; never claim CI passed.
- **Playtests:** no playtest requested; all four checkpoints `NOT REACHED`/`PENDING` (`PLAYTESTS.md`).
- **Artifact:** none yet.
- **Phase 1 preview limitation:** once built, Phase 1 ships only a scaffold + minimal preview that logs `PrismSculpt: initialized phase=1 preview`; zero player-facing tools/items/menus, no editing UI, no palette.

## Next exact action: Phase 1 Task 2

Follow `PLAN.md` Task 2 (TDD required):

1. Create `package.json` (`"name": "prismsculpt"`, `"private": true`, `"type": "module"`, `"version": "0.1.0"`, engines Node `>=24`, exact dev pins, scripts `typecheck`, `build:test`, `test:node`, `test`, `build`), generate/commit `package-lock.json` with npm.
2. Create `tsconfig.json` and `tsconfig.test.json` with the exact strict options in `PLAN.md`.
3. Write `tests/unit/config.test.mjs` first (TDD), see it fail, then implement `src/core/config.ts`, `src/adapter/bedrockApi.ts`, `src/main.ts` per `PLAN.md` exact values.
4. Run `npm run typecheck`, `npm run build:test`, `node --test`, `npm run test:node`; record real outputs in `TEST_RESULTS.md` and update `PROGRESS.md`/state at milestone.
5. Then proceed to Task 3 and Task 4 within Phase 1 only. After Task 4, the controller runs the Phase 1 verification gate, updates `.agent-state/*` + OpenCode-MEM, commits on `phase-1`, delivers the Phase 1 report, and stops. Do not start Phase 2 without an explicit developer `CONTINUE`.
