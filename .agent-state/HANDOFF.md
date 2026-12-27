# Handoff

**As of:** 2026-12-27, after Phase 1 Task 1 (commit `39dc329` on branch `phase-1`), the **architecture amendment documentation sync**, and the **public GitHub repository/CI-policy setup** (docs/state policy only; not an implementation task). Read `AGENTS.md`, `PLAN.md`, and this file at the start of every session; then `CURRENT_STATE.md`, `PROGRESS.md`, `DECISIONS.md`, `TEST_RESULTS.md`, `BLOCKERS.md`, and `PLAYTESTS.md` as needed. For architecture/testing contracts also read `docs/ARCHITECTURE.md`, `docs/API_COMPATIBILITY.md`, `docs/DATA_SCHEMAS.md`, and `docs/TESTING.md`. Reconcile with OpenCode-MEM (`opencode-mem`) when available.

## Compact state

- **Product / namespace:** PrismSculpt / `prismsculpt:`
- **Packs / artifact:** `PrismSculpt_BP`, `PrismSculpt_RP` -> `dist/PrismSculpt.mcaddon` (plus optional `.mcpack` files)
- **Repository:** `/data/data/com.termux/files/home/PrismSculpt`, branch `phase-1`, base commit `9a7d63a`; public GitHub remote `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git` (`https://github.com/AgentNex/Prism-Sculpt`), created 2026-12-27 with explicit developer approval (D-012); default branch `main` (both `main` and `phase-1` pushed)
- **Phase:** Phase 1 (Wave 1) **IN PROGRESS**; authorized wave = Wave 1 only; Phase 2 NOT AUTHORIZED
- **Next gate:** complete Phase 1 local verification; resume point = end of Task 4
- **Next task:** **Task 2** - TypeScript/Node scaffold, strict compiler config, adapter boundary, and first real Node test
- **Locked contract:** TypeScript strict + esbuild, Python 3 stdlib `build_pack.py`, Node.js LTS (`>=24`) + npm only, `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, dev pins `typescript@5.9.3`, `esbuild@0.28.2`, `@minecraft/vanilla-data@1.21.90`, `pytest==9.2.0`, `min_engine_version [1, 21, 90]`, BDS `1.26.71.1`, preview default (`--mode release` fails in Phase 1), verified palette compilation deferred to Phase 3
- **Architecture amendment (2026-12-27, docs/architecture only):** runtime block discovery/self-expanding registry separate from immutable compiled verified colour database. Discovery uses verified stable `BlockTypes.getAll()`/`BlockTypes.get()` (`@minecraft/server@2.0.0` confirms both + `BlockType.id`; no broad capability metadata) through `src/adapter/bedrockApi.ts`; pure planned `src/blocks/{types,discovery,registry,metadata,classification,compatibility,library}.ts`; orthogonal states `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`; conservative classification; never fabricate colour/properties; colour-critical features accept only `color_verified` candidates and exclude `color_unverified` by default; offline-first; no remote colour delivery claim. **Not implemented in Phase 1.**
- **Amended phase dependencies:** Phase 2 adapter discovery probes + pure registry foundation before dependent selector/colour UI completion; Phase 3 verified palette compiler + registry-backed catalogue/colour features; Phase 4 registry-backed selectors/tools with capability checks; Phase 5 large-registry/discovery/offline/recovery/performance; Phase 6 final acceptance (discover/register unbundled block at runtime, expose searchable/filterable without rebuild, remain `color_unverified` and excluded from colour math).
- **Framework/plan files:** `assets/pack_icon.png` is a base-commit file - do not modify during Phase 1 tasks. `PLAN.md` was synced by the controller for the architecture amendment (docs/architecture only) and remains controller-maintained; do not alter Phase 1 task scope.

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

## Files added/changed by architecture amendment sync (docs/state only)

- Master prompt at `/data/data/com.termux/files/home/PrismSculpt_Prompt.md` (outside repo).
- New: `docs/DATA_SCHEMAS.md`, `docs/TESTING.md`.
- Synced: `AGENTS.md`, `PLAN.md`, `KICKOFF_PROMPT.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/API_COMPATIBILITY.md`, `docs/ANDROID_INSTALL.md`, `docs/TOOL_REFERENCE.md`, and `.agent-state/{CURRENT_STATE,DECISIONS,PROGRESS,TEST_RESULTS,PLAYTESTS,HANDOFF}.md` (see `TEST_RESULTS.md` for exact documentation checks).
- OpenCode-MEM updated and read back: project `prismsculpt`, memory IDs 66 (architecture decision) and 67 (Phase 1 state/handoff), plus repository/CI policy memory saved and read back during repository setup.
- No source, build, test, config, or workflow files exist yet; amendment added none.

## Public repository, push/CI policy, and OpenCode-MEM (2026-12-27 developer instruction)

- **Public repo:** `https://github.com/AgentNex/Prism-Sculpt`; `origin` = `https://github.com/AgentNex/Prism-Sculpt.git`. GitHub repo names cannot contain spaces; `Prism-Sculpt` is the allowed slug for the requested "Prism Sculpt".
- **Exclusion:** the developer-provided master prompt `/data/data/com.termux/files/home/PrismSculpt_Prompt.md` and any developer-provided prompt workflow guides are never committed/pushed. Generated repository docs/state/PLAN/AGENTS/KICKOFF are tracked and pushed.
- **Standing instruction:** after every authorized phase and any requested generated-code/doc update, commit and push generated/changed files to this same repo; keep `main` current at phase completion; use GitHub Actions CI/CD for compile/typecheck/test/build/BDS checks whenever needed and available; only observed run URL/ID/status counts. Update OpenCode-MEM via the `opencode-mem` MCP server at milestones/phase boundaries and whenever repo/CI facts change, using verified facts only and no secrets.
- **Current state:** repo and remote exist and are public; default branch `main`; `main` and `phase-1` pushed (setup commit `cdfa06c`, with subsequent docs verification commits pushed as work proceeds). No `.github/workflows/bedrock-ci.yml` yet (Phase 1 Task 4), so no GitHub Actions/BDS run has occurred. CI/BDS remains NOT RUN (not a pass). `origin` verified as `https://github.com/AgentNex/Prism-Sculpt.git`; master prompt confirmed absent from GitHub file tree.
- **OpenCode-MEM:** pinned policy ID **68** (`repository/github-push-ci-policy`) holds this standing repository/push/CI/memory policy; read it at session start so it persists across sessions. Existing handoff ID 67 and architecture ID 66 remain.
- **Guardrail:** never create/configure a different remote, change visibility, or push elsewhere without new explicit developer approval.

## Honest status (no unverified claims)

- **Tests/build:** no automated tests or gates have run yet; no `dist/PrismSculpt.mcaddon` built yet. Task 1 and amendment-sync checks were documentation-only (file existence/content/consistency and `git diff --check`; see `TEST_RESULTS.md`). The amendment sync is not a code/test/CI/playtest result.
- **CI:** **no CI workflow and no CI run yet.** The public GitHub remote is configured (`AgentNex/Prism-Sculpt`), resolving the old no-remote blocker B-001. `.github/workflows/bedrock-ci.yml` will be created in Phase 1 Task 4 and run through GitHub Actions; until an actual run is observed via `gh run list`/`gh run watch`, record CI/BDS as NOT RUN and never claim it passed.
- **Playtests:** no playtest requested; all four checkpoints `NOT REACHED`/`PENDING` (`PLAYTESTS.md`).
- **Artifact:** none yet.
- **Phase 1 preview limitation:** once built, Phase 1 ships only a scaffold + minimal preview that logs `PrismSculpt: initialized phase=1 preview`; zero player-facing tools/items/menus, no runtime block discovery/registry/catalogue, no editing UI, no palette. The amendment is documentation/architecture only and authorizes no Phase 2 implementation.

## Next exact action: Phase 1 Task 2 (unchanged; architecture amendment did not start code work)

Follow `PLAN.md` Task 2 (TDD required), keeping the amended architecture docs as binding context (no discovery/registry implementation in Phase 1):

1. Create `package.json` (`"name": "prismsculpt"`, `"private": true`, `"type": "module"`, `"version": "0.1.0"`, engines Node `>=24`, exact dev pins, scripts `typecheck`, `build:test`, `test:node`, `test`, `build`), generate/commit `package-lock.json` with npm.
2. Create `tsconfig.json` and `tsconfig.test.json` with the exact strict options in `PLAN.md`.
3. Write `tests/unit/config.test.mjs` first (TDD), see it fail, then implement `src/core/config.ts`, `src/adapter/bedrockApi.ts`, `src/main.ts` per `PLAN.md` exact values.
4. Run `npm run typecheck`, `npm run build:test`, `node --test`, `npm run test:node`; record real outputs in `TEST_RESULTS.md` and update `PROGRESS.md`/state at milestone.
5. Then proceed to Task 3 and Task 4 within Phase 1 only. After Task 4, the controller runs the Phase 1 verification gate, updates `.agent-state/*` + OpenCode-MEM, commits on `phase-1`, pushes the phase branch and updated `main` to `origin` (`AgentNex/Prism-Sculpt`), verifies the push and any triggered GitHub Actions run, delivers the Phase 1 report, and stops. Do not start Phase 2 (including runtime block discovery/registry foundation) without an explicit developer `CONTINUE`.
