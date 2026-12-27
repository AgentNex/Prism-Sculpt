# PrismSculpt Implementation Plan

This plan is the actionable breakdown of `PrismSculpt_Prompt.md`. The prompt is the binding product specification; this file records the current wave's atomic tasks and the roadmap for later waves. Update this file when a later wave is authorized; do not execute a later wave without an explicit `CONTINUE`.

## Global Constraints (binding for every task)

- Product identity: **PrismSculpt**; namespace and all custom identifiers use `prismsculpt:`. Pack folders are `PrismSculpt_BP` and `PrismSculpt_RP`; final combined artifact is `dist/PrismSculpt.mcaddon`.
- Runtime target: Minecraft Bedrock stable Script API only. Pin exact dev/type versions `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0`; manifest module dependencies are `"2.0.0"` with no beta, preview, rc, experimental toggles, `@minecraft/debug-utilities`, or runtime companion service. `min_engine_version` is `[1, 21, 90]`.
- Toolchain: Node.js LTS + npm only (no Bun, pnpm, Yarn, or Deno); Python 3 for the deterministic build; Git/GitHub CLI optional for CI. Development dependencies are build/test-only and never shipped.
- `src/adapter/bedrockApi.ts` is the only authored TypeScript module allowed to import `@minecraft/server` or `@minecraft/server-ui`. Pure domain modules (including `src/blocks/*`) must have no Minecraft imports and consume normalized adapter descriptors/providers. Python must not embed authored game logic as JavaScript strings.
- Strict TypeScript. No `any` to silence errors, blanket `@ts-ignore`, fake ambient declarations, or unchecked casts.
- `python3 build_pack.py` is the single canonical build/package entry point. It must invoke the TypeScript check and bundle step, validate manifests/scripts/assets, stage only importable pack files, write a deterministic archive, reopen and validate it, and print a summary including SHA-256. It must exit non-zero on any failed check.
- Manifest UUIDs are fixed in committed `config/pack-config.json`; never generate UUIDs or timestamps during a build. Archive entries are sorted with fixed metadata (1980-01-01 00:00:00, mode 0644) for deterministic bytes.
- The `.mcaddon` contains only importable BP/RP content: the two pack folders with `manifest.json`, `pack_icon.png`, and (BP only) `scripts/main.js`. Never include `.git`, `node_modules`, `src`, tests, Python tooling, docs, state files, logs, secrets, or parent folders.
- No production palette values may be invented. Phases 1-2 do not generate palette data; verified palette compilation is Phase 3 work.
- Architecture amendment (2026-12-27; Phase 1 was documentation-only, and Phase 2 implemented its registry/discovery foundation): the runtime block registry is separate from the immutable compiled verified colour database. Discovery uses only verified stable `BlockTypes.getAll()`/`BlockTypes.get()` plus safe verified metadata/capability probes behind `src/adapter/bedrockApi.ts`; pure `src/blocks/*` consumes injected descriptors/providers. Track orthogonal statuses (`discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`), never fabricate colour/properties, never infer cube/safe-replace/Shape-Lock compatibility from IDs/names, and exclude `color_unverified` blocks from colour-critical features by default. Phase 1 implemented none of this code; Phase 2 implements the registry/discovery foundation and the minimal stick-triggered menu, while Phase 3+ features remain unimplemented.
- No runtime network calls, external services, or distributed generation. `tools/ci/*` may access only the official Minecraft/BDS endpoints during CI, never in the add-on. Runtime block discovery/registry and colour features must work offline; no remote colour-data delivery is implemented or claimed without a supported, secure mechanism and explicit developer approval.
- Required local gates: `npm run typecheck` (`tsc --noEmit`), `npm run build:test` followed by `node --test`, `python3 -m pytest`, and `python3 build_pack.py`. Do not replace a gate with a no-op.
- Phase gate: execute the authorized wave only. **Phases 1 and 2 are complete.** The developer's 2026-12-27 `CONTINUE` authorized **Phase 2 (Wave 2) only** (Tasks 5-13 below: adapter wrappers/discovery probes, pure runtime block registry foundation, chunk slicer/job queue, bounds/selection, safety, transaction engine/memory undo-redo, raycast/corner tools, minimal touch UI, Phase 2 preview build, and Checkpoint 1 presentation), which has now been completed and reported. **Phase 3 is not authorized and awaits an explicit developer `CONTINUE`.** Do not implement Phase 3+ features (palette compiler/verified colour database, Oklab/HSV/color math, gradient/dithering/similarity/AO, registry-backed catalogue/colour UI, builder tools, brushes, clipboard/blueprints, complete touch UI, particle visualizers). Do not leave TODO placeholders for advertised features. The architecture amendment added no Phase 1 implementation; its Phase 2 foundation scope was implemented in Tasks 5-11.
- Phase dependencies after amendment: Phase 2 adds adapter discovery probes + pure `src/blocks/*` registry foundation before dependent selector/colour UI completion; Phase 3 adds verified palette compiler + registry-backed catalogue/colour features with default `color_unverified` exclusion; Phase 4 routes all selectors/catalogues/tools through the registry with capability checks; Phase 5 gathers discovery/registry performance, offline/recovery, large-registry and non-regression evidence; Phase 6 verifies final acceptance and docs.
- Do not claim a test, CI run, playtest, or performance result that was not observed.
- Repository/publication policy (explicit developer instruction 2026-12-27): the canonical public remote is `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git` (`https://github.com/AgentNex/Prism-Sculpt`; GitHub names cannot contain spaces, so "Prism Sculpt" uses the allowed slug `Prism-Sculpt`). After every authorized phase, commit and push generated/changed code and docs to this same repository (and keep `main` current at phase completion). Never commit the developer-provided `PrismSculpt_Prompt.md` or other developer-provided prompt workflow guides. Use GitHub Actions CI/CD for required compile/typecheck/test/build/BDS checks whenever the workflow exists; only an observed run inspected via `gh run list`/`gh run watch` counts as CI evidence. Update OpenCode-MEM via the `opencode-mem` MCP server at milestones, phase boundaries, and whenever repo/CI/phase facts change, using verified facts only and no secrets.

## Verified Preflight Facts (2026-12-27)

- Project root: `/data/data/com.termux/files/home/PrismSculpt` (new repository, branch `phase-1`; no prior PrismSculpt files or OpenCode-MEM records existed).
- Toolchain: git 2.56.1, Node v24.22.3, npm 12.2.3, Python 3.14.10, pytest 9.0.2 initially observed and locally upgraded to project pin 9.2.0, gh 2.106.0 authenticated as `AgentNex`. At initial preflight no Git remote was configured; on 2026-12-27 the developer explicitly authorized and the controller created the public repo `https://github.com/AgentNex/Prism-Sculpt` with `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git`.
- Stable npm packages verified on registry: `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0` exist as stable releases. Installed declaration files were inspected: `StructureSaveMode.Memory`, `StructureManager.saveAs`/`place`/`createEmpty`, `system.runJob`/`clearJob`, `Dimension.heightRange`, `Dimension.getBlockFromRay`, `spawnParticle`, `BlockPermutation.resolve`/`getAllStates`, `ActionFormData`, `ModalFormData`, `world.afterEvents.itemUse`, and `world.beforeEvents.itemUse` exist. No `isOp`/operator-level player API exists in 2.0.0; Phase 2 permission checks must use documented supported checks such as `Player.getGameMode() === GameMode.Creative`, and that limitation must be documented.
- Block discovery preflight (2026-12-27): installed `@minecraft/server@2.0.0` declarations expose `BlockTypes.get(typeName: string): BlockType | undefined`, `BlockTypes.getAll(): BlockType[]`, and `BlockType.id: string` (also `localizationKey` per official docs, not required/used as capability proof). `BlockType` exposes no full-cube/safe-replace/state-family/gravity/interactivity capability metadata in the pinned declaration; such metadata must remain unknown unless verified through stable APIs or trusted bundled metadata. Official stable docs: `https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blocktypes?view=minecraft-bedrock-stable` and `https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blocktype?view=minecraft-bedrock-stable`.
- Official mapping (Mojang Creator Tools `add-script` skill) maps `@minecraft/server` 2.0.0 to first Minecraft release `1.21.90`, so `min_engine_version` is `[1, 21, 90]`.
- Official BDS link endpoint `https://net-secondary.web.minecraft-services.net/api/v1.0/download/links` reports Linux stable `bedrock-server-1.26.71.1.zip` at `https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip`; pin `1.26.71.1` in CI.
- `OpenCode-MEM` is exposed under the tool namespace `opencode-mem`; available methods include `mem_context`, `mem_search`, `mem_save`, `mem_update`, `mem_list_projects`, `mem_stats`, `mem_session_start`, `mem_session_summary`, and `mem_session_end`. PrismSculpt memory is maintained under project `prismsculpt`; read it at session start and update at milestones/phase boundaries and when repo/CI facts change.

---

## Architecture Amendment (2026-12-27) — Automatic Runtime Block Discovery, Registration & Self-Expanding Block Library (historical docs-only amendment; Phase 2 foundation implemented)

This amendment was originally synced as documentation/state only without advancing implementation. It did not authorize code by itself; the later Phase 2 authorization implemented its registry/discovery foundation in Tasks 5-11, while Phase 3+ consumer/colour work remains unauthorized.

**Two separate systems (never collapse):**
1. **Compiled verified colour database** — build-time reproducible `palette_db.js` (Phase 3), authoritative only for verified colour measurements and derived colour properties; immutable at runtime; must not contain fabricated entries or serve as a fixed runtime block list.
2. **Runtime block registry** — runtime-populated catalogue of block types exposed by the current Minecraft world through verified stable APIs, tracking existence/registration/metadata/capability/verification status and conservative classification; references verified colour records by canonical ID without mutating the colour database.

**Planned pure module paths:** `src/blocks/types.ts`, `discovery.ts`, `registry.ts`, `metadata.ts`, `classification.ts`, `compatibility.ts`, `library.ts` (adapter probes remain in `src/adapter/bedrockApi.ts`; zero Minecraft imports in `src/blocks/*`). **Docs:** `docs/DATA_SCHEMAS.md`, `docs/TESTING.md` (created by this amendment sync).

**Discovery/registry contract:** `BlockTypes.getAll()` enumeration and safe verified metadata/capability probes through adapter → normalized plain descriptors; diff already-registered/new/no-longer-available/revalidation-needed IDs; register new blocks at runtime without rebuild/release; deterministic ordering; canonical-ID dedupe; orthogonal statuses `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`; lookup/filter/search/category APIs; conservative categories (full solid, partial, stairs/slabs, walls/fences, decorative, transparent, plants/vegetation, gravity-affected, interactive, liquid-related, unknown/unclassified) using only verified metadata; graceful API error/unknown/missing/renamed handling; cache/invalid-cache recovery (persistence optional via supported stable API only); incremental, cached, error-safe, non-blocking mobile discovery; no repeated full scans during normal gameplay.

**Consumer gating:** registry is shared source for selector, searchable catalogue, filters, favourites/custom palettes, gradient/recommender, HSV/brightness/contrast remapping, dithering, Shape Lock, material replacement, brushes, blueprint/selection workflows. Colour-critical features accept only registered `color_verified` candidates with required capability flags and exclude `color_unverified` by default; any user-selected fallback must be off by default, labelled non-fabricating, and never feed placeholder swatches into colour math. Shape Lock/material replacement/brushes require verified metadata/family/state compatibility; unknown stays unknown. Offline-first; versioned independently validated colour-data format may be architected as a future extension only — no remote delivery/companion/network/account dependency or claim without a supported, secure mechanism and explicit approval.

**Phase dependency impact:** Phase 2 includes adapter discovery probes + pure registry/discovery foundation before dependent UI/colour features can complete; Phase 3 includes registry-backed catalogue/colour features with status exclusion; Phase 4 wires all selectors/catalogues/tools through registry capability checks; Phase 5 measures large-registry/discovery/world-load/offline/recovery/non-regression; Phase 6 verifies final acceptance (discover/register a block absent from bundled registry/palette at runtime and expose it searchable/filterable without rebuild, while remaining `color_unverified` and excluded from colour math). Phase 1 remains scaffold-only; no source/build/test/config/workflow files are added by this amendment.

---

# Wave 1 (Phase 1) — Repository scaffold, compiler, local tests, and CI foundation

## Task 1: Durable documentation and project-state contract

**Goal:** Create the durable project documents and `.agent-state/` files that encode the locked PrismSculpt contract and honest Phase 1 status. No gameplay code.

**Files (create):**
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

**Requirements:**
- `AGENTS.md`: permanent coding guardrails from the Global Constraints, tech/API lock, adapter boundary rule, forbidden patterns, exact verification gates, and phase-gate rule.
- `KICKOFF_PROMPT.md`: concise continuation-safe instructions for new agent sessions: read `AGENTS.md`, `PLAN.md`, and `.agent-state/HANDOFF.md`; one `CONTINUE` authorizes exactly one next wave; never claim unverified results; stop after the phase report.
- `README.md`: purpose, honest Phase 1 status (scaffold + minimal preview only; no editing tools yet), stable-only target, Termux prerequisites/setup, exact build/test commands, output locations, directory overview, limitations of Bedrock sandbox, and phase workflow.
- `docs/ARCHITECTURE.md`: adapter boundary, pure modules, planned job/undo flow (future phases), palette generation path (future), pack build path, and what Phase 1 actually ships.
- `docs/API_COMPATIBILITY.md`: exact pinned npm versions and integrity/registry evidence, `min_engine_version` `[1,21,90]` with official mapping link, verified 2.0.0 declarations (listed in preflight facts), limitation that no operator API exists in 2.0.0, official documentation links, and BDS version. Include the source URLs actually used: `https://www.npmjs.com/package/@minecraft/server/v/2.0.0`, `https://www.npmjs.com/package/@minecraft/server-ui/v/2.0.0`, `https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/minecraft-server?view=minecraft-bedrock-stable`, `https://raw.githubusercontent.com/Mojang/minecraft-creator-tools/main/plugins/minecraft/skills/add-script/SKILL.md`, and `https://net-secondary.web.minecraft-services.net/api/v1.0/download/links`.
- `docs/ANDROID_INSTALL.md`: Termux build/export guidance using `python3 build_pack.py`, locating `dist/PrismSculpt.mcaddon`, importing on Android, disposable Creative world, no experimental toggles, storage-permission troubleshooting; clearly state that the Phase 1 preview only logs a startup marker and has no editing UI yet.
- `docs/TOOL_REFERENCE.md`: state plainly that Phase 1 ships zero player-facing tools/items; do not document unimplemented Phase 2+ tools.
- `.agent-state/CURRENT_STATE.md`: Phase 1 in progress on branch `phase-1`, authorized wave = Wave 1 only, next gate = complete Phase 1 local verification; Phase 2 not authorized; resume point is end of Task 4.
- `.agent-state/DECISIONS.md`: record locked choices: TypeScript + esbuild, Python stdlib build, pinned API 2.0.0, min engine `[1,21,90]`, `phase-1` branch in new repo (no worktree because no prior work exists), default preview build, palette deferred to Phase 3.
- `.agent-state/PROGRESS.md`: Phase 1 checklist with Task 1 marked done (after implementation), Tasks 2-4 pending; later phases not started.
- `.agent-state/TEST_RESULTS.md`: header/table ready for entries; state no tests have run yet (do not fabricate).
- `.agent-state/BLOCKERS.md`: record the original no-Git-remote blocker, now resolved by D-012 (public `origin` configured with explicit developer approval); local workflow/parser fixture verification is still required and the real GitHub Actions run is recorded only after the Task 4 workflow exists and an actual run is observed.
- `.agent-state/PLAYTESTS.md`: four checkpoints from the prompt, all `NOT REACHED`/`PENDING` (no playtest requested until Phase 2); never mark passed without developer report.
- `.agent-state/HANDOFF.md`: compact state, branch, files, next task (Task 2), and honest no-CI-yet status.
- `.gitignore`: ignore `node_modules/`, `build/`, `dist/`, `.pytest_cache/`, `__pycache__/`, `*.pyc`, `.superpowers/`, `.env`, `.DS_Store`, temp/log artifacts, while keeping committed config/docs/state files. Do not ignore `.agent-state/`.

**Tests:** Verify all listed files exist, are non-empty, agree on product name, namespace, pack names, API versions, `min_engine_version`, commands, and Phase 1-only status. Run `git diff --check`.

**Definition of Done:** Every file above exists and is consistent with this plan and the prompt; no unimplemented feature is advertised.

---

## Task 2: TypeScript/Node scaffold, strict compiler config, adapter boundary, and first real Node test

**Goal:** Provide a strict, bundled TypeScript build path and one pure, tested module without adding game features beyond a minimal Phase 1 boot marker.

**Files (create):**
- `package.json`
- `package-lock.json`
- `tsconfig.json`
- `tsconfig.test.json`
- `src/main.ts`
- `src/adapter/bedrockApi.ts`
- `src/core/config.ts`
- `tests/unit/config.test.mjs`

**Exact values:**
- `package.json`: `"name": "prismsculpt"`, `"private": true`, `"type": "module"`, `"version": "0.1.0"`, engines Node `>=24`.
- Dev dependencies pinned exactly (no `^`/`~`): `@minecraft/server: "2.0.0"`, `@minecraft/server-ui: "2.0.0"`, `@minecraft/vanilla-data: "1.21.90"`, `typescript: "5.9.3"`, `esbuild: "0.28.2"`. Generate and commit `package-lock.json` with npm.
- Scripts: `"typecheck": "tsc --noEmit"`, `"build:test": "tsc -p tsconfig.test.json"`, `"test:node": "npm run build:test && node --test"`, `"test": "npm run test:node"`, `"build": "python3 build_pack.py"`.
- `tsconfig.json`: `target: ES2022`, `module: ESNext`, `moduleResolution: Bundler`, `lib: ["ES2022"]`, `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `isolatedModules: true`, `verbatimModuleSyntax: true`, `forceConsistentCasingInFileNames: true`, `noEmit: true`, include `src/**/*.ts`, exclude `build`, `dist`, `node_modules`. If `skipLibCheck` is needed for third-party declarations, document why; it must not be used to hide an error in authored source.
- `tsconfig.test.json`: extends `tsconfig.json`; `noEmit: false`, `outDir: "build/test"`, `rootDir: "src"`, `declaration: false`, `sourceMap: false`; include only pure modules (`src/core/config.ts`).
- `src/core/config.ts` (pure, no Minecraft imports): `PRISMSCULPT_NAMESPACE = "prismsculpt"`, `DEFAULT_SLICE_SIZE = 16`, `DEFAULT_MAX_BLOCKS_PER_TICK = 256`; exported `WorkSliceConfig` (`x`, `y`, `z`, `maxBlocksPerTick` readonly numbers) and frozen `DEFAULT_WORK_SLICE_CONFIG = { x: 16, y: 16, z: 16, maxBlocksPerTick: 256 }`; `validateWorkSliceConfig(input)` rejects non-integers, values `< 1`, slice volume `x*y*z > 4096`, or `maxBlocksPerTick < 1` with descriptive `Error`, and returns a new frozen object (does not mutate input). Document these are defaults for future operation slicing, not an editing feature in Phase 1.
- `src/adapter/bedrockApi.ts`: only file importing `@minecraft/server` / `@minecraft/server-ui`. Minimal typed boundary: import `system` from `@minecraft/server`; import `ActionFormData` and `ModalFormData` from `@minecraft/server-ui`; export `BOOT_MARKER = "PrismSculpt: initialized phase=1 preview"`; export idempotent `initializeRuntime()` that uses `system.run` once to call `console.info("[PrismSculpt] " + BOOT_MARKER)`; expose typed factory wrappers `createActionForm()` and `createModalForm()` returning the engine form objects so both API packages are type-checked. No world edits, events, network calls, or Phase 2 behavior.
- `src/main.ts`: imports `initializeRuntime` from `./adapter/bedrockApi.js` and calls it once; minimal orchestration only.
- `tests/unit/config.test.mjs`: ESM Node test using `node:test` and `node:assert/strict`; imports `../../build/test/core/config.js`; tests namespace, default values/frozen state, volume exactly 4096 accepted, rejects zero/negative/non-integer/volume > 4096/bad budget, does not mutate input, and returned object is frozen. No Minecraft imports.

**Build/check notes:** `npm install` must generate the lockfile; verify `npm ci` succeeds from it later. `node --test` discovers tests/unit. TDD required: write test first, run `npm run build:test` + `node --test` to see failure, implement, rerun green. Before committing run `npm run typecheck`, `npm run test:node`, and `node --test` (after `npm run build:test`). Report exact output. The generated bundle from `src/main.ts` will be produced later by `build_pack.py` via local `esbuild` (`--bundle --format=esm --external:@minecraft/server --external:@minecraft/server-ui`), not by this task.

**Definition of Done:** `npm run typecheck` passes; `npm run build:test && node --test` runs real passing tests; lockfile exists with exact pins; only the adapter imports Minecraft APIs.

---

## Task 3: Deterministic Python build pipeline, manifests, pack icon, and integrity tests

**Goal:** Implement `build_pack.py` to type-check, bundle, generate deterministic manifests, stage, package, reopen/validate, and hash the minimal Phase 1 preview `.mcaddon`.

**Files (create):**
- `build_pack.py`
- `requirements-dev.txt` (exactly `pytest==9.2.0`)
- `pytest.ini` (`[pytest]`, `pythonpath = .`, `testpaths = tests/python`)
- `config/pack-config.json`
- `assets/pack_icon.png` (controller supplies a valid 128x128 RGB PNG; builder copies it byte-for-byte)
- `tests/python/test_pack_builder.py`
- `tests/python/test_pack_integrity.py`

**Exact config values in `config/pack-config.json`:**
- `product`: `"PrismSculpt"`, `namespace`: `"prismsculpt"`, `version`: `[0, 1, 0]`, `minEngineVersion`: `[1, 21, 90]`
- `api`: `{ "server": "2.0.0", "serverUi": "2.0.0" }`
- `behaviorPack`: `folder` `"PrismSculpt_BP"`, `name` `"PrismSculpt BP"`, `description` `"PrismSculpt behavior pack - Phase 1 preview."`, `uuid` `"7b64fe7b-d02c-47b3-9260-cd4464630abf"`, `dataModuleUuid` `"884eb08a-894a-4070-b2eb-23b7d5deb2e8"`, `scriptModuleUuid` `"8af49a83-8dad-4962-a336-e83436e2183a"`
- `resourcePack`: `folder` `"PrismSculpt_RP"`, `name` `"PrismSculpt RP"`, `description` `"PrismSculpt resource pack - Phase 1 preview."`, `uuid` `"563333b9-df1f-47da-9849-b554996c05d0"`, `resourcesModuleUuid` `"120c7bcc-b474-4995-b402-e4642084a0e5"`
- `scriptEntry`: `"scripts/main.js"`, `packIcon`: `"assets/pack_icon.png"`, `moduleVersion`: `[1, 0, 0]`
- `outputs`: `{ "directory": "dist", "addon": "PrismSculpt.mcaddon", "behaviorPack": "PrismSculpt_BP.mcpack", "resourcePack": "PrismSculpt_RP.mcpack" }`
- `bds`: `{ "version": "1.26.71.1" }`

**Generated manifests:**
- Both: `format_version: 2`; header fields from config (`name`, `description`, `uuid`, `version`, `min_engine_version`).
- BP modules: data module `{type:"data", uuid:dataModuleUuid, version:[1,0,0]}` and script module `{type:"script", language:"javascript", uuid:scriptModuleUuid, version:[1,0,0], entry:"scripts/main.js"}`.
- RP modules: `[{type:"resources", uuid:resourcesModuleUuid, version:[1,0,0]}]`.
- BP `dependencies`: `[{"uuid": rp.uuid, "version": rp.version}, {"module_name":"@minecraft/server","version":"2.0.0"}, {"module_name":"@minecraft/server-ui","version":"2.0.0"}]` (in that order).
- JSON serialization: UTF-8, `ensure_ascii=False`, `indent=2`, trailing newline.

**`build_pack.py` required behavior (Python 3 stdlib only unless pytest imports it):**
- CLI `--mode {preview,release}` default `preview`; `--config` default `config/pack-config.json`; `--root` maybe optional is not required. Preview default. Release mode must fail clearly in Phase 1 because palette/release requirements are not configured yet; never label Phase 1 as release.
- Importable clean functions so tests call them directly: config load/validation; manifest generation; manifest validation; deterministic zip writer; archive validator; SHA-256 helper; main build.
- Validate config: required fields, UUID format (`uuid.UUID` and canonical string), all five UUIDs unique, versions are 3 non-negative ints within sane bounds, API version strings are exact stable semver without `-`, `minEngineVersion == [1,21,90]`, pack folder basenames match expected names and contain no traversal, script entry relative and ends `.js`, output filenames end `.mcaddon`/`.mcpack`.
- Verify `package.json` and `package-lock.json`; pins for `@minecraft/server` and `@minecraft/server-ui` must equal config API versions; required local binaries `node_modules/.bin/tsc` and `node_modules/.bin/esbuild` must exist (error tells developer to run `npm ci`). Use `sys.executable`-independent Python; invoke `node_modules/.bin/tsc --noEmit` from repo root and local esbuild to bundle `src/main.ts` into a temporary staging `scripts/main.js` with flags `--bundle --format=esm --platform=neutral --target=es2020 --external:@minecraft/server --external:@minecraft/server-ui --log-level=warning`. Fail on non-zero exit and include stderr. Do not print or embed secrets.
- Generate manifests to clean temp staging directories; copy pack icon to both packs; copy bundled `scripts/main.js` to BP only. Assert referenced files exist and are non-empty; assert bundle contains the boot marker string and has no source map/tests.
- Deterministic zip: sorted entry names; `ZipInfo.date_time = (1980, 1, 1, 0, 0, 0)`, `compress_type = ZIP_DEFLATED`, `compresslevel = 9`, `external_attr = 0o100644 << 16`, `create_system = 3`. `.mcaddon` entries prefixed `PrismSculpt_BP/` and `PrismSculpt_RP/`; each `.mcpack` has its pack files at archive root. Build each archive in memory/deterministic order. Output to `dist/` via temp-file-then-replace to avoid partial artifacts. Do not embed build timestamps/random values.
- Archive allowlist for `.mcaddon`: exactly `PrismSculpt_BP/manifest.json`, `PrismSculpt_BP/pack_icon.png`, `PrismSculpt_BP/scripts/main.js`, `PrismSculpt_RP/manifest.json`, `PrismSculpt_RP/pack_icon.png`. Reopen with `zipfile.ZipFile`, `testzip()` is None, no duplicate names, parse both manifests, validate schemas/required modules/dependencies/entrypoint/UUID uniqueness/RP dependency link/UA versions. Reject forbidden content and unexpected entries.
- Validate manifest structure: header format_version 2, required name/description/UUID/version/min_engine_version, BP has one data + one script module with matching UUIDs, entry file exists, RP resources module, script dependencies exact, BP dependency references RP header UUID and version, no beta module version, no duplicate UUIDs across all manifest UUIDs.
- Write sidecars outside archives: `dist/PrismSculpt.mcaddon.sha256` (format `<64 lowercase hex>  PrismSculpt.mcaddon\n`), equivalent `.sha256` for separate packs, and deterministic `dist/build-metadata.json` (product, namespace, mode, pack versions, API versions, min engine, palette `{configured: false, entries: 0}`, artifacts with file/size/sha256). Print concise summary: mode, output path, byte size, pack versions, palette count/status, SHA-256.
- Palette step: Phase 1 has no palette config. Clearly print `Palette: not configured (Phase 3 work)`; do not create fake palette entries or a `palette_db.js`.

**Tests (pytest, import `build_pack`):**
- `test_pack_builder.py`: valid config; rejects duplicate UUID; rejects malformed UUID; rejects invalid versions; generates expected manifests/UUIDs/dependencies; rejects malformed manifest (missing entry, missing server dependency, wrong RP dependency UUID/version, beta API version, wrong min engine); deterministic zip bytes across repeated builds of same stage (same SHA-256); SHA-256 sidecar format. Use temp dirs; no network and no npm needed for pure tests.
- `test_pack_integrity.py`: generated valid fixture archive passes validator and reopens; rejects missing required file; rejects forbidden/unexpected entries (`.git/...`, `node_modules/...`, `src/main.ts`, `tests/...`, `README.md`, `.env`, `PrismSculpt_BP/__pycache__/x.pyc`, root-level extra file); rejects BP/RP dependency mismatch; rejects script module entry missing in archive; validates separate `.mcpack` archives contain files at root and only allowed files. Ensure tests actually inspect archive contents.

**Definition of Done:** `python3 -m pytest` passes all Python tests; `python3 build_pack.py` builds `dist/PrismSculpt.mcaddon` (and separate `.mcpack` files) from the real TS source, reopens/validates it, prints SHA-256, and repeated runs produce identical archive SHA-256; artifact contains only allowlisted files.

---

## Task 4: BDS smoke helpers, fixture tests, GitHub Actions workflow, and Termux command wiring

**Goal:** Provide a real headless Linux BDS smoke-test pipeline for CI, with parser unit tests, and trigger it through GitHub Actions on the configured public remote; report only an actually observed run.

**Files (create):**
- `.github/workflows/bedrock-ci.yml`
- `tools/__init__.py` and `tools/ci/__init__.py` (empty package markers for deterministic imports)
- `tools/ci/inspect_bds_logs.py`
- `tools/ci/run_bds_smoke.py`
- `tests/python/test_bds_logs.py`
- `tests/python/test_bds_smoke.py`
- `tests/fixtures/bds/good-startup.log`
- `tests/fixtures/bds/bad-script-error.log`
- `tests/fixtures/bds/bad-manifest-error.log`
- `tests/fixtures/bds/bad-missing-marker.log`
- `tests/fixtures/bds/good-informational-scripting.log`

**`inspect_bds_logs.py` requirements:**
- Importable `inspect_text(text, expected_markers)` returning a structured result (e.g., dataclass with `ok`, `findings`, `missing_markers`) and CLI reading one or more log files plus repeatable `--expect` (default includes `PrismSculpt: initialized`), exiting 0 only if no findings and all expected markers present.
- Failure patterns (case-insensitive, documented in module docstring and reported with line numbers): (a) `[Scripting]` line containing error/exception/failure keywords such as error, exception, failed, failure, TypeError, ReferenceError, SyntaxError, RangeError, unhandled, rejection, reject, stack trace, cannot find module, failed to load/run — but a harmless informational `[Scripting]` line (e.g. `[Scripting] [INFO] Script engine initialized`) must pass; (b) manifest/pack parse/rejection/load failures (failed to load/parse behavior/resource pack or manifest, invalid manifest/UUID/version/dependency, unknown dependency, pack rejected, content pack load failure, missing manifest, script module not found); (c) missing script entry/module errors (`scripts/main.js` not found/missing, failed/unable to load script, cannot find module, missing script module); (d) expected marker absent (test world did not run PrismSculpt BP). Include a READY marker constant `Server started.` but leave ready-timeout enforcement to the runner.
- `run_bds_smoke.py` may use parser function; return nonzero on any finding.

**`run_bds_smoke.py` requirements (stdlib only):**
- CLI: `--addon` (default `dist/PrismSculpt.mcaddon`), `--bds-version` (default from passed value; require exact semver), `--workdir` (default `build/bds`), `--logs-dir` (default `build/bds-logs`), `--ready-timeout` seconds (default 120), `--boot-window` seconds (default 5).
- Resolve official coarse-grained link list from `https://net-secondary.web.minecraft-services.net/api/v1.0/download/links` (constants), find `serverBedrockLinux`; require HTTPS, host in `{www.minecraft.net, minecraft.net}` (accept exact `www.minecraft.net` as returned), path ends with `/bedrock-server-{bds_version}.zip` and matches pinned version; otherwise fail with clear error. Download via `urllib.request` streaming to workdir with a sane size cap (e.g., 300 MB), validate `zipfile.testzip()` and required entries (`bedrock_server`, `server.properties`, `behavior_packs/`, `resource_packs/`). Extract safely with path traversal/symlink rejection. Never use non-official mirrors.
- Read packed manifests from `.mcaddon` (use `build_pack`-equivalent local zip reading; avoid requiring build_pack import? importing `build_pack` is fine since repo root in sys.path).
- Create fresh disposable world under extracted server dir: `worlds/prismsculpt-smoke/` with `levelname.txt`, `world_behavior_packs.json` (`pack_id` = BP header UUID, `version` = BP version), `world_resource_packs.json` (RP equivalent). Patch/extend `server.properties` with minimal documented keys: `server-name=PrismSculpt Smoke`, `gamemode=creative`, `difficulty=peaceful`, `allow-cheats=true`, `online-mode=false`, `level-name=prismsculpt-smoke`, `server-port=19132`, `server-portv6=19133`, `view-distance=4`, `tick-distance=4`, `max-threads=1`, `allow-list=false`, `enable-lan-visibility=false`, `content-log-file-enabled=true`. Preserve any other default lines; ensure no secrets. Copy addon's packs into `behavior_packs/PrismSculpt_BP` and `resource_packs/PrismSculpt_RP`.
- Launch `./bedrock_server` in extracted dir with env `LD_LIBRARY_PATH=.` and `cwd=dir`, new process group, stdout+stderr combined into `logs/bds.log` (and `logs/launch.json` with non-secret process metadata? optional). Wait up to ready timeout for `Server started.` marker, fail on process exit before ready or timeout. After ready, wait boot window (short bounded, default 5s) to collect script output, then terminate cleanly (`SIGTERM`, wait, then `SIGKILL` fallback). Run `inspect_text` with expected markers `PrismSculpt: initialized`; fail if non-zero exit, timeout, log findings, missing marker. Always save raw logs to logs dir, print concise status, and exit non-zero on any failure. If `bedrock_server` binary can't run on current platform (e.g., Termux), script should fail clearly rather than skip.
- No BDS binary committed. License note in docstring: CI downloads from official Minecraft endpoint at runtime and respects distribution terms.
- Unit tests `test_bds_smoke.py` must avoid network/launching BDS: test `select_official_linux_url` accepts official pinned URL and rejects wrong host/version/path; test safe extraction rejects `../evil` and absolute paths; test `mount_addon` creates expected world pack JSON/server.properties/pack files from a temp addon generated via `build_pack` fixture helpers (or minimal temp zip with manifests); test launch failure/timeout path using a tiny fake executable script if feasible and deterministic (e.g., temp `bedrock_server` that prints logs; runner should allow `--binary`? optional). Keep tests hermetic.

**Workflow `.github/workflows/bedrock-ci.yml`:**
- Triggers: `push` and `pull_request` on `main` and `phase-*` branches? Use `on: push` (all branches) and `pull_request`; safe. `permissions: contents: read`. `timeout-minutes` global 20.
- `ubuntu-latest`; checkout `actions/checkout@v4`; setup-node `actions/setup-node@v4` with `node-version: 24`, `cache: npm`; setup-python `actions/setup-python@v5` with `python-version: '3.12'`; install `libcurl4` only if needed? Avoid unnecessary sudo; BDS may need libcurl4 on Ubuntu 24.04 (probably installed). Could add a step `sudo apt-get update && sudo apt-get install -y --no-install-recommends libcurl4` for compatibility; safe.
- Steps: `npm ci`; `python -m pip install -r requirements-dev.txt`; `npm run typecheck`; `npm run build:test`; `node --test`; `python -m pytest`; `python build_pack.py --mode preview`; inspect addon via Python? build already validates; `python tools/ci/run_bds_smoke.py --addon dist/PrismSculpt.mcaddon --bds-version "$BDS_VERSION" --logs-dir build/bds-logs --workdir build/bds` with env `BDS_VERSION: 1.26.71.1`; upload artifacts `dist/`, `build/bds-logs/` with `if: always()`, `if-no-files-found: warn`.
- Workflow must be valid YAML and must not reference secrets.

**Definition of Done:** Log parser fixture tests pass (good logs pass, each bad fixture fails for the right documented reason, harmless informational Scripting line passes); smoke helper unit tests pass; workflow file exists and pins BDS 1.26.71.1 and official endpoint; push to the configured public remote `origin` and inspect the real GitHub Actions run via `gh run list`/`gh run watch`; record the observed run URL/ID and true status (or exact infrastructure failure) in `.agent-state/TEST_RESULTS.md`. Never claim CI passed unless the run was observed.

---

## Wave 1 Verification Gate (controller runs after all tasks)

From repo root, fresh install if needed:

```sh
npm ci
npm run typecheck
npm run build:test
node --test
python3 -m pytest
python3 build_pack.py --mode preview
```

Then verify:

- `dist/PrismSculpt.mcaddon` exists; open zip and list exact entries; size and SHA-256 recorded.
- Run build twice and compare `.mcaddon` SHA-256 equality (determinism).
- Ensure no forbidden files inside archive.
- `git diff --check`; commit all Phase 1 work on `phase-1`.
- Push the branch (and updated `main`) to `origin` (`AgentNex/Prism-Sculpt`); inspect the actual GitHub Actions run with `gh run list` and `gh run watch <RUN_ID> --exit-status`, and record observed run URL/ID/status. Never claim CI passed without observed evidence.
- Update `.agent-state/*` and `OpenCode-MEM` with actual results, then produce the Phase 1 report and stop.

---

# Wave 2 (Phase 2) — Adapter, safe execution engine, Memory Undo/Redo, raycast, selection, and runtime block-registry foundation

Authorized by the developer's explicit `CONTINUE` after the Phase 1 report (2026-12-27). **Status: Phase 2 is COMPLETE (Tasks 5-13 done; reported) — see `.agent-state/PROGRESS.md` and `TEST_RESULTS.md`.** Scope was Phase 2 only; Phase 3+ is NOT authorized and awaits an explicit developer `CONTINUE`. Dependent selector/colour/complete-UI features were not exposed; the registry foundation landed before Phase 3/4 depend on it. All pure modules have zero Minecraft imports and are tested with plain Node via `tsconfig.test.json`; `src/adapter/bedrockApi.ts` remains the only Minecraft import boundary.

## Task 5: Adapter wrappers and verified BlockTypes discovery/metadata probes

**Goal:** Complete typed stable Bedrock wrappers in `src/adapter/bedrockApi.ts` for the Phase 2 surface and prove the pinned declaration contract and adapter-only import boundary with automated tests.

**Files:**
- Modify: `src/adapter/bedrockApi.ts`
- Create: `tests/unit/adapter-boundary.test.mjs` (static boundary + pinned declaration contract tests; do not import Minecraft packages in Node)
- Modify if needed: `tsconfig.test.json` (include pure modules only; never the adapter)

**Requirements:**
- Keep `src/adapter/bedrockApi.ts` the sole module importing `@minecraft/server` / `@minecraft/server-ui`; no `any`, no fake ambient declarations, no beta/preview imports, no runtime network.
- Update `BOOT_MARKER` to `PrismSculpt: initialized phase=2 preview` (keep the `PrismSculpt: initialized` prefix used by BDS smoke tooling).
- Add typed, defensive wrappers (plain normalized results, never leaking raw engine objects into pure modules) for:
  - Discovery: `discoverBlockDescriptors()` using verified stable `BlockTypes.getAll()` and `BlockType.id` only, normalizing to `DiscoveryOutcome` descriptors with `source: "stable-api"` and no invented metadata; `lookupBlockDescriptor(id)` using `BlockTypes.get(id)`; catch API errors and return structured `DiscoveryOutcome` errors instead of throwing. Create a `createBlockDiscoveryProvider()` implementing the pure provider interface (adapt the literal object shape to avoid importing pure modules into the adapter if that would invert the boundary; the provider is structurally compatible). Document in code that pinned `@minecraft/server@2.0.0` `BlockType` exposes only `id`, so metadata/capabilities remain unknown.
  - Block/world reads and writes: `getDimensionInfo(dimensionId)` with `Dimension.heightRange` (`min`/`max`), `inspectBlock(dimensionId, position)` returning `"block"` (with `typeId`, `isAir`, `isLiquid`), `"air"`, `"outside_height"`, or `"unloaded_or_unknown"`; never treat undefined/unloaded as air. `setBlockType(dimensionId, position, blockId)` using `BlockPermutation.resolve` and `Block.setPermutation`/`Block.setType`; on missing block fail with a structured error and never silently edit air. `checkChunksLoaded(dimensionId, bounds)` sampling every coordinate (or bounded deterministic samples for large volumes; keep it safe) and returning `"loaded" | "unloaded" | "unknown"`.
  - Players and permissions: `getPlayerContext(playerId)` using `Player.getGameMode() === GameMode.Creative` mapped to `"creative" | "survival" | "adventure" | "spectator" | "unknown"`, dimension id, head location, view direction, and name/id; return `undefined` if the player disconnected. Document the pinned 2.0.0 limitation: there is no operator-level player API; destructive operations require documented `GameMode.Creative` check only.
  - Raycast: `raycastForSelection(playerId, maxDistance)` using `Dimension.getBlockFromRay` with `getHeadLocation()` and `getViewDirection()`, returning plain `{ ok: true; blockId; location; face? }` or structured miss/error; never mutates the world.
  - Jobs: `submitGeneratorJob(generator)` via `system.runJob` and `cancelGeneratorJob(jobId)` via `system.clearJob`.
  - Structures / Memory Undo: `saveMemoryStructure(identifier, dimensionId, bounds)` using `StructureManager.createFromWorld(identifier, dimension, from, to, { includeBlocks: true, includeEntities: false, saveMode: StructureSaveMode.Memory })`; `placeMemoryStructure(identifier, dimensionId, min, options?)` using `StructureManager.place(id, dimension, location, { includeBlocks: true, includeEntities: false, integrity: 1 })`; `deleteStructure(identifier)` via `StructureManager.delete`; `hasStructure(identifier)` via `StructureManager.get`. Catch errors into structured plain results. Document verified pinned declarations: `Structure.saveAs(identifier, StructureSaveMode.Memory)`, `StructureManager.createFromWorld` with `saveMode: Memory`, `StructureManager.place`, `delete`, `get`, and that exact maximum structure sizes are not stated in the pinned declarations (Phase 2 safety caps edits to 16^3/4096 blocks and each axis <= 64).
  - UI/events: `showActionMenu(playerId, spec)` creating `ActionFormData` with title/body/buttons and returning selected index or `undefined` when cancelled/closed/disconnected (handle rejected `show()` promises safely); `sendActionBar(playerId, text)` via `onScreenDisplay.setActionBar` with safe fallback; `subscribePrismSculptMenuTrigger(callback)` subscribing to `world.afterEvents.itemUse` and `world.afterEvents.playerInteractWithBlock` for `minecraft:stick`, delivering plain `{ playerId, itemTypeId }` and returning an unsubscribe function. Do not create custom items in Phase 2.
- Keep existing `initializeRuntime()` idempotent boot log and `createActionForm`/`createModalForm`; `initializeRuntime()` must only log the marker (discovery scheduling lives in `src/main.ts` so world load is not blocked).
- Tests must read the pinned `node_modules/@minecraft/server/index.d.ts` and `index.d.ts` / `@minecraft/server-ui/index.d.ts` to assert verified signatures exist (`BlockTypes.get`, `BlockTypes.getAll`, `BlockType.id`, `StructureSaveMode.Memory`, `StructureManager.createFromWorld`/`place`/`delete`/`get`, `Structure.saveAs`, `System.runJob`/`clearJob`, `Dimension.heightRange`, `getBlockFromRay`, `Player.getGameMode`, `GameMode.Creative`, `ActionFormData.show`) and scan `src/**/*.ts` so only `src/adapter/bedrockApi.ts` imports `@minecraft/*`, no forbidden beta/experimental/`debug-utilities` imports or network/`fetch` tokens appear, and the adapter uses each required stable wrapper. These static tests must fail before the adapter update and pass after.

**Steps:**
1. Write `tests/unit/adapter-boundary.test.mjs` first; run `npm run build:test` then `node --test tests/unit/adapter-boundary.test.mjs` and observe failure (missing wrappers/marker).
2. Implement the adapter changes and update `BOOT_MARKER` references required for `npm run typecheck` only (full build config updates happen in Task 12).
3. Run `npm run typecheck` and `npm run test:node`. Expected: typecheck clean, all Node tests pass including the new static contract tests.
4. Commit with message `feat: complete Phase 2 adapter wrappers and BlockTypes probes`.

**Definition of Done:** Wrapper surface compiles under strict TS with no suppressed errors; boundary/declaration static tests pass; pinned `BlockType.id`-only and no-`isOp` limitations are documented in code and (Task 13) docs.

## Task 6: Pure runtime block schema, registry, discovery, metadata, classification, compatibility, and library foundation

**Goal:** Implement the pure, zero-Minecraft-import runtime block registry foundation and comprehensive tests.

**Files (create):**
- `src/blocks/types.ts`
- `src/blocks/metadata.ts`
- `src/blocks/classification.ts`
- `src/blocks/compatibility.ts`
- `src/blocks/registry.ts`
- `src/blocks/discovery.ts`
- `src/blocks/library.ts`
- `tests/unit/block-discovery.test.mjs`
- `tests/unit/block-registry.test.mjs`
- `tests/unit/block-compatibility.test.mjs`
- Modify: `tsconfig.test.json` to include `src/blocks/**/*.ts` (pure modules only)

**Requirements:**
- Types/schema: canonical block ID normalization/validation (lowercase `namespace:path`; reject malformed IDs safely with reported error), `DiscoveredBlockDescriptor`, `DiscoveryOutcome`/`DiscoveryError`, `BlockCategory`, `CapabilityStatus`, `VerifiedBlockMetadata`, `RegisteredBlockRecord` (or equivalent typed record with orthogonal fields per `docs/DATA_SCHEMAS.md`), `BlockStateTag` exact tokens, `BlockLookupResult`, `VerifiedColorSource`/read-only verified colour record view, filter/search types.
- Orthogonal statuses stay independent: `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`; registration never implies `color_verified`; `color_verified` only from a valid record in the injected immutable verified colour source; `unsupported` is feature/operation-relative with a reason.
- Registry: deterministic ordering independent of provider order (stable canonical sort/tie-break), duplicate registration is a no-op/rejected without second record, default newly discovered block is `registered` + `available` + `color_unverified` + classification `unknown` + capabilities `unknown`; metadata only from validated descriptors (never inferred from ID/name); previously registered block absent from an authoritative enumeration becomes `available: false`/unavailable and is excluded from default catalogue/candidate results; failed enumeration with errors and zero descriptors does not mark all blocks unavailable; refresh/revalidation idempotent; immutable frozen records and read-only colour source (never mutate).
- Lookup/filter/search/category APIs: `getBlock(id)` with distinct `invalid_id` / `unknown_id` / `unavailable` errors; list/filter by availability/category/colorStatus/metadataVerified/capability; search by canonical ID substring case-insensitive, deterministic order, optional limit; catalogue view exposes `color_unverified`/unknown indicators; state-tag view includes feature-relative `unsupported` when requested capability is unsupported.
- Discovery: `normalizeDiscoveryOutcome` dedupes malformed/duplicate descriptors and reports errors; `diffDiscovery`; incremental/bounded `IncrementalDiscovery` session that calls provider `enumerate()` once per explicit start/refresh, processes at most a configured batch per `step()`, resumes without duplicates/omissions, reports progress/errors, and never repeatedly full-scans during normal gameplay (instrument provider call count); optional cache JSON parse with schema/version validation; invalid/missing/corrupt cache is recoverable by fresh enumeration and cache is never authoritative.
- Classification: `classifyBlock(metadata)` returns only a valid verified category or `"unknown"`; conservative; no inference from IDs/names.
- Compatibility/capability: derive capability statuses from verified metadata only (`full_cube`, `safe_replace`, `shape_lock`, etc.); unknown stays unknown; explicit `false`/incompatible metadata yields `unsupported`; Shape Lock compatibility checks require both blocks available/registered/metadata-verified with matching family and compatible state keys, with clear failure reasons; colour-critical candidate gating accepts only available registered `color_verified` records satisfying required flags and excludes `color_unverified` by default; catalogue/selector can include registered unverified blocks for non-colour feature decisions, but feature checks reject unknown/unsupported/unavailable safely; no fabricated colour/property values; palette reads never mutate source.
- Library facade: shared consumer API combining registry + incremental discovery + catalogue/search/filter + colour-candidate gating + shape-lock/material/operation checks + cache hydrate/parse; synthetic dynamically discovered block absent from the initial seed registers without rebuild, appears searchable/filterable in catalogue while remaining `color_unverified`, and is excluded from colour candidates.
- Performance/recovery: 10k+ synthetic registry lookup/filter/search/duplicate rejection/idempotent refresh smoke remaining responsive (use generous test timeout but assert correctness and that incremental steps stay bounded); cache loss/corrupt/invalid-schema recovery tests; offline/no-network test (no `fetch`/`XMLHttpRequest`/network imports in `src/`).

**Steps:**
1. Write failing Node tests for the behaviours above before implementation; run `npm run build:test` and `node --test` to observe RED (missing modules/behaviour).
2. Implement minimal pure modules in dependency order (`types` → `metadata`/`classification`/`compatibility` → `registry` → `discovery` → `library`).
3. Run `npm run typecheck` and `npm run test:node`. Expected: all tests pass including existing `config.test.mjs`.
4. Commit with message `feat: add pure runtime block registry and discovery foundation`.

**Definition of Done:** All listed tests exist and pass; no Minecraft imports in `src/blocks/*`; unknown/unverified honesty and immutable colour-source separation proven; large-registry smoke passes; no TODO placeholders.

## Task 7: Pure chunk slicer and bounded job queue

**Goal:** Implement pure chunk slicing and bounded generator scheduling.

**Files (create):**
- `src/geometry/chunkSlicer.ts`
- `src/core/jobQueue.ts`
- `tests/unit/chunk-slicer.test.mjs`
- `tests/unit/job-queue.test.mjs`
- Modify: `tsconfig.test.json` to include `src/geometry/**/*.ts` and `src/core/**/*.ts` (pure modules only)

**Requirements:**
- `chunkSlicer.ts`: default slice volume `16 x 16 x 16` (`DEFAULT_WORK_SLICE_CONFIG` from `src/core/config.ts`), max slice volume validation, deterministic slices over inclusive bounds; every intended coordinate covered exactly once with no overlap/omission for varied sizes (1, 2, 17, non-multiples), negative origins, and partial edge slices; deterministic documented ordering; expose slice descriptors and position iteration; `sliceBounds`/`iterateSlicePositions`/`iterateWorkBatches` (batches bounded by `maxBlocksPerTick` without losing or duplicating coordinates); reject invalid bounds/config with descriptive errors.
- `jobQueue.ts`: pure FIFO bounded job queue accepting generator jobs that yield progress per bounded batch; `runTick()` executes at most `maxStepsPerTick` yields per tick (default 1) and stops/yields without unbounded synchronous loops; resumes generator exactly without duplicate operations; tracks progress/counters, job completion/failure/cancellation; `cancelJob(id)` prevents further steps and cleans generator; thrown errors fail only that job with structured error and queue continues; idle state; helper to run to completion for tests; no Minecraft imports.

**Steps:**
1. Write both test files first; observe RED via `npm run build:test` + `node --test`.
2. Implement the pure modules (reuse `bounds` if Task 8 not yet present: define a minimal pure `BlockBounds`/`BlockPosition` type in `src/geometry/bounds.ts` as part of this task only if needed, or implement bounds in Task 8 first? Ruling: create `src/geometry/bounds.ts` core normalization/volume helpers in this task so chunk slicer can consume it; Task 8 extends bounds with selection-related helpers and tests. Keep bounds pure.)
3. Run `npm run typecheck` and `npm run test:node`. Expected: all tests pass.
4. Commit with message `feat: add pure chunk slicer and bounded job queue`.

**Definition of Done:** Coverage/no-overlap/edge/negative tests and bounded-yield/resume/cancel/error tests pass.

## Task 8: Pure bounds, coordinate normalization, selection, and distance-lock/raycast logic

**Goal:** Complete pure geometry/selection foundations.

**Files (modify/create):**
- `src/geometry/bounds.ts`
- `src/core/selection.ts`
- `tests/unit/geometry.test.mjs`
- Maybe `src/geometry/raycast.ts` if a separate pure raycast helper is warranted (update this plan only if added).

**Requirements:**
- Bounds: integer finite coordinate validation, normalize reversed corners, inclusive min/max, volume calculation (overflow safe), contains/intersects, `clampBoundsToHeight(bounds, {min,max})` clamping Y to dimension height and returning no-overlap as undefined/error; invalid inputs rejected with clear errors; chunk key helper for unloaded-chunk sampling.
- Selection: pure Pos1/Pos2 state with optional dimension binding, set corner (normalizes via bounds), clear, selection bounds/summary; changing dimension resets/clears conflicting corner safely with a notice; missing/incomplete selection yields structured error; selection corner tool target resolution from a raycast hit (hit block location) and replacement/confirmation; distance-lock value validation/clamping (e.g., integer 1–16, default 8) and pure rejection helper if hit distance exceeds lock.
- Tests: reversed corners, negative coordinates, clamping at height boundaries, fully out-of-height rejection, selection workflow, corner order, dimension change handling, distance lock bounds, no crash on invalid inputs.

**Steps:**
1. Write failing `tests/unit/geometry.test.mjs`; observe RED.
2. Implement/extend modules; run `npm run typecheck` and `npm run test:node`; expected all pass.
3. Commit with message `feat: add pure bounds and selection logic`.

**Definition of Done:** All geometry/selection/distance-lock tests pass; negative/reversed/height edge cases proven.

## Task 9: Pure safety guards

**Goal:** Implement conservative safety checks for destructive world operations.

**Files (create):**
- `src/core/safety.ts`
- `tests/unit/safety.test.mjs`

**Requirements:**
- Permission check using documented creative mode gate (`"creative"` only); reject survival/adventure/spectator/unknown with clear reason; document no `isOp` API in pinned 2.0.0 (comment/docs).
- Reject invalid block identifiers (canonical validation), invalid/negative/overflow bounds, unsafe volume/block-count over configured limit (default edit cap 4096 and per-axis snapshot cap 64; callers may request smaller caps), unloaded/unknown chunk data (never treat unknown/unloaded as air), missing selection, cancellation, and failed capability checks with structured error codes and messages.
- Clamp partially out-of-height selections to dimension height with an explicit warning; fully outside height rejects. Dimension height range validation (min <= max, finite integers).
- Registry/capability integration: optional block record/feature requirement check rejects unknown/unsupported/unavailable capability or color-critical use of `color_unverified` with actionable reasons; no silent fallback to air or destructive edits.
- Structured result type `{ ok: true; ... } | { ok: false; code; message }`; deterministic and pure.

**Steps:**
1. Write `tests/unit/safety.test.mjs` first; observe RED.
2. Implement `src/core/safety.ts`; run `npm run typecheck` and `npm run test:node`; expected all pass.
3. Commit with message `feat: add pure safety guards for destructive edits`.

**Definition of Done:** Permission, invalid IDs, unsafe bounds, height clamp/reject, block-count, unloaded/unknown chunk, cancellation, and capability rejection tests pass.

## Task 10: Transaction engine, Bedrock memory structure undo/redo, and history pointer logic

**Goal:** Implement the pure transaction lifecycle and undo/redo history using injected snapshot/job ports; verify the adapter's memory-structure contract is sufficient.

**Files (modify/create):**
- `src/core/undo.ts`
- `src/core/engine.ts`
- `tests/unit/undo.test.mjs`
- `tests/unit/engine.test.mjs`
- Possibly `tests/unit/adapter-boundary.test.mjs` extensions for memory structure signature checks (if not already covered in Task 5)

**Requirements:**
- `undo.ts`: pure history pointer/state machine with bounded max entries (default e.g. 16/32): record new entry truncates redo branch and evicts oldest snapshots returning their IDs for cleanup; `canUndo`/`canRedo`/`peekUndo`/`commitUndo`/`peekRedo`/`commitRedo` so failed restores leave pointer unchanged; `clearHistory` returns snapshot IDs to delete; entry includes id, label, dimensionId, normalized bounds, before/after memory structure IDs, partial flag; repeated undo/redo, new edit after undo, bounded history, failure state tests. Snapshot identifier generation deterministic (`prismsculpt:ps_tx_<n>_before`/`_after`, canonical valid, no random values).
- `engine.ts`: pure `TransactionEngine` taking injected ports `{ getHeightRange, checkChunks, isBlockAvailable, setBlock, saveStructure, placeStructure, deleteStructure }`; safety checks (Task 9) + registry/capability validation optional; before any mutation saves valid `before` memory snapshot; fill operation runs through chunk slicing/job queue generator yielding bounded batches; completion captures `after` snapshot and records history; failure before snapshot -> no mutation; failure/cancel mid-job -> rollback via before snapshot and report rolledBack; rollback failure -> preserve recovery snapshot and record partial history entry with clear error (never silently lose snapshot); post-snapshot failure handling safe; undo/redo check creative permission, restore via `placeStructure(before/after)`, commit pointer only on success, delete evicted snapshots, fail safely for unavailable/unloaded/outside-height/unknown block/capability reasons; entire engine has no Minecraft imports.
- Verify pinned declarations for `StructureSaveMode.Memory`, `createFromWorld`/`place`/`delete`/`get`, `Structure.saveAs` and document exact size limits absent from declarations; adapter Task 5 wrappers implement snapshot calls.

**Steps:**
1. Write failing `undo.test.mjs` and `engine.test.mjs` with fake ports/registry; observe RED.
2. Implement `undo.ts` then `engine.ts`; run `npm run typecheck` and `npm run test:node`; expected all pass.
3. Commit with message `feat: add transaction engine and memory-structure undo redo`.

**Definition of Done:** History pointer/failure tests and engine lifecycle tests (snapshot-before-mutation, sliced execution, undo/redo, rollback, partial failure, permission/capability rejection) pass.

## Task 11: Minimal touch UI, raycast selection corner tools, and controller

**Goal:** Provide a mobile-ergonomic minimal touch UI controller and pure menu models that use the selection/raycast/engine foundations without coupling discovery to world load.

**Files (create/modify):**
- `src/ui/menus.ts` (pure menu model/action definitions)
- `src/ui/controllers.ts` (pure controller with injected ports)
- `tests/unit/touch-ui.test.mjs`
- Modify: `tsconfig.test.json` to include the pure UI modules only
- Extend Task 5 adapter wiring only if a missing wrapper is discovered (document ruling if so)

**Requirements:**
- Menu model: title/body/buttons with stable action ids: set Pos1 (raycast target, distance-locked), set Pos2, fill small selection with `minecraft:stone` (Phase 2 test edit; max 512 blocks for the test edit), Undo, Redo, Discovery status, Close. Body clearly shows current selection (Pos1/Pos2, dimensions, volume) and discovery status; includes clear `color_unverified`/non-colour note; no colour selector/colour features.
- Pure controller injected ports (player context, raycast, menu show, messages, fill start, undo/redo, discovery status): per-player selection state; opening menu handles cancelled/closed forms, disconnected players, missing/invalid selection, raycast miss, non-creative permission, and unsafe/failed operations with clear user-facing messages and no crash; Pos1/Pos2 actions use distance-locked raycast and selected hit block; Fill action calls engine fill for current selection with small cap; Undo/Redo invoke engine; Discovery status reports counts/errors without blocking; re-entrancy guard if menu already open.
- Tests: menu model contents/status text; controller select Pos1/Pos2 workflow, dimension change reset notice, fill start, undo/redo, discovery status, closed/disconnected/miss/invalid selection messages, capability/permission errors surfaced, no silent fallback; form index action mapping out-of-range safe.

**Steps:**
1. Write `tests/unit/touch-ui.test.mjs` first; observe RED.
2. Implement `menus.ts` and `controllers.ts`; run `npm run typecheck` and `npm run test:node`; expected all pass.
3. Commit with message `feat: add minimal touch UI models and selection controller`.

**Definition of Done:** Controller/menu tests pass; UI stays minimal and touch-oriented; discovery status never blocks UI actions.

## Task 12: Runtime integration, Phase 2 preview build/package updates, and preview artifact

**Goal:** Wire the Phase 2 foundations into `src/main.ts`, update deterministic packaging for Phase 2 preview, and build the Phase 2 `.mcaddon`.

**Files (modify/create):**
- `src/main.ts`
- `build_pack.py` (Phase 2 marker/descriptions/release-mode message update; keep deterministic pipeline and archive allowlist unchanged)
- `config/pack-config.json` (Phase 2 preview descriptions; fixed UUIDs unchanged; version stays deterministic; optional bump to `[0, 2, 0]`? Ruling in ledger: keep or bump; if bumped update tests)
- `tests/python/test_pack_builder.py`, `tests/python/test_pack_integrity.py`, `tests/python/test_bds_smoke.py`, `tests/python/test_bds_logs.py` as needed for Phase 2 marker/description/expected tests (preserve Phase 1 fixtures if still valid)
- `tests/unit/runtime-wiring.test.mjs` (static/behavior checks appropriate without Minecraft runtime)
- Possibly `.github/workflows/bedrock-ci.yml` only if marker/checks need adjusting (workflow already runs all gates + BDS smoke; avoid unnecessary changes)

**Requirements:**
- `src/main.ts` initializes runtime marker, creates registry/library with adapter discovery provider, starts incremental discovery **non-blocking** (enqueue bounded step job via `system.run`/`runJob` only after startup tick; provider enumeration happens in the background job, not synchronously at module load); logs concise discovery summary/errors safely (no error spam); wires stick item-use trigger to touch UI controller; provides adapter-backed ports to engine/controller; engine fill/undo/redo uses `submitGeneratorJob` for bounded queue ticks; no unbounded loops; no network.
- Build pipeline: `build_pack.py` typechecks and bundles full `src/main.ts` (esbuild already bundles from main; ensure pure modules included); boot marker updated to Phase 2; release mode still fails clearly until Phase 3 palette; archive allowlist remains exactly the 5 importable entries; deterministic build/SHA-256; no docs/tests/source in archive.
- Python tests updated so all pass; add/tighten test that archive excludes forbidden content and that bundle contains Phase 2 marker; verify adapter stable API strings do not include beta/preview.
- Static Node test verifies `src/main.ts` wires menu trigger/discovery/UI/engine and doesn't synchronously call adapter discovery at module top-level (or uses scheduler).
- Build twice with `python3 build_pack.py --mode preview`, confirm identical SHA-256 and archive entries; record artifact size/hash in state (final gate Task 13).
- Update `docs/TOOL_REFERENCE.md` / `README.md` / `docs/ANDROID_INSTALL.md`? Documentation/state reconciliation is Task 13; Task 12 can update only docs needed for the Phase 2 preview notice if necessary, but keep scope focused.

**Steps:**
1. Write failing runtime wiring/Python marker tests; observe RED.
2. Implement `src/main.ts` wiring and build/config updates.
3. Run `npm run typecheck`, `npm run test:node`, `python3 -m pytest -q`, and `python3 build_pack.py --mode preview`. Expected: all pass; preview build succeeds.
4. Commit with message `feat: wire Phase 2 runtime UI and preview build`.

**Definition of Done:** Phase 2 preview artifact builds deterministically and archive-validates; runtime wiring compiles and is statically tested; discovery init is non-blocking; all Node/Python tests pass.

## Task 13: Phase 2 verification gate, docs/state reconciliation, fresh review, push/CI/BDS, and report

**Goal:** Complete the Phase 2 gate and deliver the Phase 2 report with Checkpoint 1 card; stop before Phase 3.

**Files (modify/create):**
- `.agent-state/{CURRENT_STATE,PROGRESS,DECISIONS,TEST_RESULTS,BLOCKERS,PLAYTESTS,HANDOFF}.md`
- `docs/{ARCHITECTURE,API_COMPATIBILITY,DATA_SCHEMAS,TESTING,TOOL_REFERENCE,ANDROID_INSTALL}.md`, `README.md`, `KICKOFF_PROMPT.md` as needed
- `PLAN.md` (mark Phase 2 tasks complete/verification gate section only if useful; preserve roadmap for Waves 3-6 unauthorized)
- `tests/unit/adapter-boundary.test.mjs` or other regression tests if review/CI finds issues

**Requirements:**
- Full local gate from clean state: `npm ci --no-audit --no-fund`, `python3 -m pip install -r requirements-dev.txt`, `npm run typecheck`, `npm run build:test`, `node --test`, `python3 -m pytest`, `python3 build_pack.py --mode preview` twice with identical SHA-256, archive open/allowlist check, `git diff --check`.
- Fresh-context review of the whole Phase 2 branch per executing-plans (use subagent reviewer if available); re-grade findings; Critical/Important fixed in one TDD pass with tests; Minors deferred in ledger and final message.
- Reconcile docs/state honestly: Phase 2 features/limitations (BlockType.id-only metadata; no isOp/creative gate; memory structure limits not declared; minimal stick-triggered touch UI; `minecraft:stone` test edit; no palette/colour features yet), observed test counts, artifact SHA-256/size, CI/BDS run URLs, Checkpoint 1 still PENDING until developer reports.
- Commit all Phase 2 work on `phase-2`; push `phase-2` and update/push `main` to same commit (authorized by developer standing instruction D-012; one CONTINUE authorizes Phase 2 only).
- Observe real GitHub Actions runs via `gh run list` and `gh run watch <RUN_ID> --exit-status`; record run IDs/status and BDS log evidence; if CI fails, fix root cause with TDD and re-run gates.
- Update OpenCode-MEM (project `prismsculpt`) with Phase 2 completion/handoff/CI facts (no secrets); reconcile `.agent-state/`.
- Deliver Phase 2 report in Section 6.5 format with Checkpoint 1 card; stop before Phase 3.

**Steps:**
1. Implement docs/state and any review fixes; run full gate; record exact outputs.
2. Fresh review via subagent; fix Critical/Important with RED→GREEN; re-run suite.
3. Commit, push `phase-2` and `main`; observe CI/BDS; update state/memory if CI changes facts; final commit/push if needed and verify CI on final commit.
4. Report and stop.

**Definition of Done:** Full Phase 2 gate green locally and in observed GitHub Actions/BDS CI; deterministic Phase 2 preview artifact verified; docs/state/memory reconciled; fresh review completed; Checkpoint 1 card presented as PENDING; Phase 3 not started.

---

## Roadmap (Waves 3-6; not authorized yet; no Task headings)

- **Wave 3 (Phase 3):** verified palette compiler/provenance/versioned colour-data validation (immutable `palette_db.js` only, not a fixed runtime block list), Oklab/HSV, registry-backed catalogue/selector with `color_unverified` indicators, gradients, dithering, similarity, AO, Shape Lock capability gating, color UI wiring, dynamic-block/no-rebuild and registry/colour separation tests, Checkpoint 2 (including documented in-game discovery procedure).
- **Wave 4 (Phase 4):** Tinker/Extrude/Smear/Bulldozer, 3D brushes, clipboard/blueprints/transforms, complete touch UI with registry-backed selector/catalogue/search/filters/favourites/tool pickers and capability enforcement, particle visualizers, Checkpoint 3 (including dynamically discovered block capability checks and large-catalogue responsiveness).
- **Wave 5 (Phase 5):** synthetic stress workloads, performance measurements (including large synthetic registry/discovery/world-load/lookup/filter/search), offline/recovery/edge-case hardening, undo limits, release candidate, Checkpoint 4 (including catalogue responsiveness/discovery non-blocking).
- **Wave 6 (Phase 6):** final release audit, docs (ARCHITECTURE, API_COMPATIBILITY, DATA_SCHEMAS, TESTING), Android export helper, clean build, CI/BDS verification, final `PrismSculpt.mcaddon` acceptance checklist including runtime discovery/registration/catalogue acceptance and verified-colour-only gating.

The detailed prompt sections 2-16 remain binding for these waves. Expand this plan with concrete tasks only when the developer authorizes the next wave with `CONTINUE`.
