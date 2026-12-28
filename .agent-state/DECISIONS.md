# Decisions

Accepted decisions for PrismSculpt (custom identifiers use the `prismsculpt:` namespace prefix). Later changes require developer approval and an explicit recorded decision.

## D-001 - TypeScript + esbuild for all in-game logic

- **Decision:** Author all in-game logic in strict TypeScript under `src/`, bundled with local `esbuild@0.28.2` (dev-only) invoked by `build_pack.py`.
- **Rationale:** Type safety against the Bedrock declarations, a single deterministic bundling step, and no runtime dependency beyond the bundle.
- **Constraints:** Strict TypeScript settings from `PLAN.md`; no `any` to silence errors, blanket `@ts-ignore`, fake declarations, or unchecked casts. No authored game logic embedded as JavaScript strings in Python.

## D-002 - Python 3 stdlib build pipeline

- **Decision:** `python3 build_pack.py` is the single canonical build/package entry point, implemented with Python 3 standard library (pytest only for tests) and `requirements-dev.txt` pinning `pytest==9.2.0`.
- **Rationale:** Reproducible local Termux build, deterministic manifests/archive output, and a single validation/exit-code boundary.
- **Constraints:** It invokes local `tsc --noEmit` and esbuild, validates config/manifests/archive, writes deterministic zip bytes, reopens and validates the archive, writes SHA-256 sidecars and `build-metadata.json`, and exits non-zero on any failure.

## D-003 - Pinned stable API 2.0.0

- **Decision:** Pin `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0` exactly (no `^`/`~`), with manifest module dependencies `"2.0.0"` and dev pin `@minecraft/vanilla-data@1.21.90`.
- **Rationale:** Stable-only contract verified on the npm registry and in installed declarations during preflight; fixes the adapter boundary against a known declaration set.
- **Constraints:** No beta/preview/rc versions, experimental toggles, or `@minecraft/debug-utilities`. Any incompatibility follows the compatibility stop rule and requires developer approval.

## D-004 - Minimum engine `[1, 21, 90]`

- **Decision:** `min_engine_version` is `[1, 21, 90]` in generated manifests and `config/pack-config.json`.
- **Rationale:** Official Mojang Creator Tools `add-script` mapping places `@minecraft/server` 2.0.0 first in Minecraft `1.21.90`.

## D-005 - `phase-1` branch in a new repository; no worktree

- **Decision:** Work on branch `phase-1` in the existing new repository at `/data/data/com.termux/files/home/PrismSculpt`; do not create a Git worktree.
- **Rationale:** The repository was newly initialized with no prior PrismSculpt work (`main` base commit `9a7d63a` contains only `PLAN.md` and `assets/pack_icon.png`), so there is no existing work to isolate from. At initial preflight no Git remote was configured; this was superseded by D-012 on 2026-12-27, when the developer explicitly approved creating and pushing to the public remote.

## D-006 - Default build mode is preview

- **Decision:** `python3 build_pack.py` defaults to `--mode preview`; preview is the only valid mode in Phase 1. `--mode release` must fail clearly until palette/release requirements are configured.
- **Rationale:** Phase 1 ships only a scaffold and minimal preview; never label preview output as release.

## D-007 - Palette compilation deferred to Phase 3

- **Decision:** Phase 1 has no palette config, no palette data, and no `palette_db.js`; the build reports `Palette: not configured (Phase 3 work)`. Palette compiler/data work is deferred to Phase 3.
- **Rationale:** Product spec forbids invented palette values and sequences palette provenance/compilation into Phase 3. `config/palette-config.json` and `data/palette/*` are Phase 3 additions.

## D-008 - Phase-gated single-wave authorization

- **Decision:** Each explicit `CONTINUE` authorizes exactly one next wave. Feedback/review messages do not advance phases. Phase 1 (Wave 1) was authorized first and completed; the developer's 2026-12-27 `CONTINUE` authorized Phase 2 (Wave 2) only, which is now complete. Phase 3+ (palette compiler/verified colour database, colour math/UI, catalogue/selector, builder tools, brushes, clipboard, particles, complete touch UI) remains unauthorized.
- **Rationale:** Required by the developer prompt's phase-gate contract. Verification, state updates, OpenCode-MEM update, phase report, and stop are required at each phase boundary.

## D-009 - Separate runtime block registry from compiled verified colour database (2026-12-27 architecture amendment)

- **Decision:** Implement runtime block discovery and a self-expanding block registry in a later authorized phase (Phase 2 foundation before dependent Phase 3/4 selector/colour UI) as a separate system from the immutable compiled verified colour database (`palette_db.js`). Discovery enumerates `BlockTypes.getAll()`/`BlockTypes.get()` through verified stable APIs in `src/adapter/bedrockApi.ts`, passes normalized plain descriptors to pure `src/blocks/*` modules (`types.ts`, `discovery.ts`, `registry.ts`, `metadata.ts`, `classification.ts`, `compatibility.ts`, `library.ts`), diffs IDs, registers new blocks at runtime without rebuild/republish, prevents duplicates, keeps deterministic ordering, supports lookup/filter/search/category APIs, handles missing/renamed/unavailable blocks and invalid/missing cache gracefully, and stays incremental/cached/non-blocking on mobile. The bundled colour database remains immutable, authoritative only for verified colour measurements, not a fixed runtime block list, and never generated/fabricated for unbundled blocks.
- **Rationale:** Long-lived forward compatibility within the locked stable API contract; mobile performance; honest separation between block existence and measured colour.
- **Phase 1 effect:** Documentation/architecture only; no `src/blocks/*`, adapter discovery code, palette database, or UI added by this amendment.
- **Evidence/limitation:** Installed `@minecraft/server@2.0.0` declarations expose `BlockTypes.get(typeName): BlockType | undefined`, `BlockTypes.getAll(): BlockType[]`, and `BlockType.id: string`; `BlockType` exposes no broad full-cube/safe-replace/state-family/gravity/interactivity metadata. Any additional field/API must be verified in exact pinned declarations before use; never call beta/experimental/undocumented/internal APIs.

## D-010 - Orthogonal verification states, conservative classification, and colour gating (2026-12-27 architecture amendment)

- **Decision:** Runtime block records track orthogonal statuses that may coexist: `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`. Registration/discovery never implies verified colour. Newly discovered blocks without verified colour records are registered immediately and exposed in searchable/filterable selector/catalogue with clear `color_unverified` indicator; unknown metadata/categories remain explicitly unknown/unclassified; never infer full-cube/non-interactive/no-gravity/safe-replacement/Shape-Lock compatibility from block ID/display name. Conservative classification uses only verified stable API metadata/capabilities or trusted bundled metadata.
- **Consumer rule:** All selector/catalogue/filter/favourites/custom palette/tool material pickers/brushes/tools consume the shared registry and check verified capabilities. Colour-critical features (Oklab gradient, HSV/brightness/contrast remapping, dithering, similarity, AO colour shading, colour-based replacement) accept only registered `color_verified` candidates with required flags and exclude `color_unverified` blocks by default. Any fallback must be off by default, explicitly selected/labelled as unverified/non-colour-measurement behaviour, non-fabricating; neutral placeholder swatches never enter colour math; Shape Lock/material replacement/brushes require verified metadata/family/state compatibility.
- **Rationale:** Prevent fabricated colour/property inference and destructive misuse while still making newly available blocks discoverable/usable for safe compatible operations.

## D-011 - Offline-first colour-data extension only; no remote delivery claim (2026-12-27 architecture amendment)

- **Decision:** Runtime block discovery/registry and all colour/UI features must work offline with no external services, companion server, account requirement, or unsupported networking/beta APIs. Architect a versioned, independently validated colour-data format (schema/version, provenance, licensing, measurement method, validation) for future extension only. Do not implement remote colour-data delivery or claim automatic remote colour updates unless a genuinely supported, secure client-side delivery mechanism is identified and explicitly approved by the developer. Build compiles only immutable verified colour data/static data; never a fixed runtime block list.
- **Rationale:** Preserve runtime independence and honest capability claims; aligns with stable-only API lock and offline mobile design.

## D-012 - Public GitHub repository, push/CI/CD policy, and persistent OpenCode-MEM handoff (2026-12-27 explicit developer instruction)

- **Decision:** Create and use the public GitHub repository `AgentNex/Prism-Sculpt` (`https://github.com/AgentNex/Prism-Sculpt`) as canonical `origin` (`https://github.com/AgentNex/Prism-Sculpt.git`). GitHub repository names cannot contain spaces, so the requested "Prism Sculpt" uses the allowed slug `Prism-Sculpt`. The developer explicitly authorized creating the public repo and pushing generated code/doc files, while excluding prompt workflow guides they provided (the master prompt at `/data/data/com.termux/files/home/PrismSculpt_Prompt.md` remains outside the repository and is never committed/pushed).
- **Standing workflow:** After every authorized phase and any requested generated-code/doc update, commit and push the resulting generated/changed files to this same public repository on the authorized branch (keeping `main` current at phase completion). Use GitHub Actions CI/CD for compile/typecheck/test/build/BDS checks whenever needed and available; record only actual observed run URL/ID/status from `gh run list`/`gh run watch`, never claimed results. Update OpenCode-MEM via the `opencode-mem` MCP server at every milestone/phase boundary and whenever repo/CI/phase facts change, using verified facts only and no secrets; `.agent-state/` remains durable local fallback.
- **Guardrails:** Never create/configure other remotes, change visibility, or push to a different remote without new explicit developer approval. Never push ignored scratch/build/dependency/log/secret files or developer-provided prompt guides. Runtime add-on behavior remains offline; CI network access is limited to documented official Minecraft/BDS endpoints.
- **Status at adoption:** Repository created and `origin` configured; default branch set to `main`; `main` and `phase-1` pushed (setup commit `cdfa06c`). OpenCode-MEM pinned policy record ID 68 (`repository/github-push-ci-policy`) stores this standing instruction for future sessions.
- **Status at Phase 1 completion (2026-12-27):** `.github/workflows/bedrock-ci.yml` exists and is pushed; `phase-1` and `main` carry Phase 1 work through commit `500a0a6` plus the Phase 1 completion docs/state commit. Observed GitHub Actions `Bedrock CI` runs passed on commit `500a0a6`: [run 52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) (`phase-1`) and [run 52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) (`main`), including headless BDS `1.26.71.1` smoke. Earlier observed failures (`52061252070` relative path launch; `52061444418`/`52061444061` content-log console output) were fixed in `ac8d9bd`/`500a0a6`; full evidence is in `TEST_RESULTS.md`.

## D-013 - Runtime-validated console lookup in the adapter (no ambient declarations)

- **Decision:** In `src/adapter/bedrockApi.ts`, access the runtime console through `Reflect.get(globalThis, "console")` and `Reflect.apply` while validating the object/function shapes, instead of adding ambient declarations, fake types, `any`, or `@ts-ignore`.
- **Rationale:** The pinned `@minecraft/server@2.0.0` declarations and ES2022-only TypeScript lib do not declare a `console` global, but the Bedrock script runtime provides `console.info`. Keeping the lookup in the adapter preserves strict type safety and the adapter-only Minecraft import boundary without weakening compiler settings.
- **Scope:** Adapter-only; pure modules still receive no engine globals or Minecraft imports.

## D-014 - Headless BDS smoke verification uses official BDS with console content logging and resolved paths

- **Decision:** The Phase 1 CI smoke runner downloads Linux BDS `1.26.71.1` at runtime from the official link list endpoint `https://net-secondary.web.minecraft-services.net/api/v1.0/download/links`, validates the official HTTPS URL/path/version, extracts safely, mounts the add-on's BP/RP into a fresh disposable world, launches `bedrock_server` on GitHub Actions `ubuntu-latest` only, and inspects `bds.log` for the `Server started.` ready marker and the `PrismSculpt: initialized` script marker. The runner resolves server/binary/log paths to absolute paths before `Popen(cwd=...)`, patches `server.properties` with `content-log-console-output-enabled=true`, and copies `ContentLog*.txt` into `build/bds-logs` for artifacts.
- **Rationale:** Actual GitHub Actions runs showed two requirements for reliable headless verification: relative binary/log paths break when `Popen` changes working directory, and script `console.info` output does not reach stdout unless content-log console output is enabled. Both fixes are covered by hermetic TDD regression tests.
- **Constraints:** No BDS binary is committed; no non-official mirrors; no secrets; local Termux BDS execution is not claimed and must fail clearly rather than skip if attempted on an unsupported platform. CI evidence counts only after an observed run via `gh run list`/`gh run watch`.
- **Phase 2 CI regression fix (commit `d573df0`):** the log inspector now strips zero-count summary phrases (`errors 0`, `0 errors`, `errors: 0`) before matching scripting error keywords, so informational PrismSculpt discovery summaries pass while nonzero counts (e.g. `errors 2`) still fail. Covered by TDD regression tests; full pytest count moved 120 -> 124.

## D-015 - Phase 2 implementation rulings and review outcomes (2026-12-27)

- **Decision:** Phase 2 work runs on branch `phase-2` in the canonical repository (no worktree); the minimal touch menu trigger is `minecraft:stick`; the Phase 2 test edit block is `minecraft:stone` with a 512-block cap; preview pack version stays `[0, 1, 0]`. Adapter discovery descriptor types remain adapter-local plain structural interfaces (no adapter import from pure `src/blocks/*` and no Minecraft import into pure modules). `showMenuQueue` test helper precedence over custom `options.showMenu` is test-only.
- **Transaction/history rules:** fills run through `createFillJobGenerator()` scheduled by `submitGeneratorJob`; Undo/Redo preview with `previewHistory` and execute inside `createHistoryJobGenerator` scheduled through `submitGeneratorJob` (never synchronously in a menu handler); Undo/Redo/preview/`clearHistory` reject with `fill_in_progress` while a fill is active; snapshot pointers move only after successful structure placement; failures preserve recovery snapshots where rollback fails.
- **Player-context rule:** the controller re-resolves player context after `await showMenu` and validates `context.id === playerId`; a game-mode change denies destructive actions via the fresh creative check; a dimension change clears selection and returns `player_context_changed` without performing the action.
- **Review outcome:** fresh whole-branch review found no Critical and 3 Important defects (all fixed in one TDD RED→GREEN pass with regression tests; Node 133→137). Deferred non-blocking Minor findings: outer generator exception logging in `submitGeneratorJob`; discovery cap 4096 leaves session active for >262k descriptors; UI volume check vs engine 64-axis snap cap mismatch; unbounded retained job metadata; `showActionMenu` button-length validation if non-string buttons skipped.
- **Evidence/limitations:** pinned `@minecraft/server@2.0.0` exposes `BlockType.id` only (no broad capability metadata), no `isOp` API (creative-mode gate only), and does not declare exact memory structure size limits. Phase 2 preview has no palette/colour data, colour math, catalogue/selector UI, builder tools, brushes, clipboard, or particles; `--mode release` fails clearly until Phase 3.

## Preflight reference facts (not decisions)

- Verified 2026-12-27: git 2.56.1, Node v24.22.3, npm 12.2.3, Python 3.14.10, pytest 9.0.2 initially installed and locally upgraded to project pin 9.2.0, gh 2.106.0 authenticated as `AgentNex`. At initial preflight no Git remote was configured; after explicit approval the public remote `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git` is configured (D-012).
- BDS pinned version `1.26.71.1` per official download links endpoint.
- Verified 2026-12-27 in installed `@minecraft/server@2.0.0` declarations and official stable docs: `BlockTypes.getAll(): BlockType[]`, `BlockTypes.get(typeName: string): BlockType | undefined`, `BlockType.id: string`; no broad block capability/structure metadata in pinned `BlockType`. Docs: `https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blocktypes?view=minecraft-bedrock-stable` and `.../blocktype?view=minecraft-bedrock-stable`.
- `assets/pack_icon.png` is committed on the base commit and must remain untouched; `PLAN.md` was originally controller-maintained and has now been synced by the controller for the 2026-12-27 architecture amendment (docs/architecture only, Phase 1 scope unchanged).

## D-016 - Verified palette source and measurement rules (Phase 3)

- **Decision:** Use the MIT-licensed `hhhzzzsss/MCBlockColors` dataset at commit `e8b3f57cdd012ada1344d20efce4c157602ecb83` (2022-06-18) as the verified colour source. Extract only `cube_all` block models, exclude `structure_block*`, collapse duplicate canonical IDs, normalize to Bedrock canonical IDs using documented aliases, and cross-check against Bedrock `1.26.71.1` resource `blocks.json` (case-normalized key union) plus the Blockpedia Bedrock list.
- **Measurement:** Include pixels with alpha >= 128; reject all-transparent textures; sRGB is the per-channel mean rounded half away from zero; `v` is the population standard deviation of linearized-sRGB relative luminance, clamped to `[0,1]`, rounded half away from zero to 4 decimals. Set only `FULL_CUBE`; invent no family/state metadata.
- **Result:** 221 verified entries, target 500, shortfall 279 reported. No fabricated entries to meet the target. Generated `palette_db.js` contains only schema fields; sRGB is reconstructed at runtime from verified HSV and the compiler verifies the HSV->sRGB round trip.

## D-017 - Phase 3 implementation rulings (2026-12-28)

- **Decision:** Pure colour modules live in `src/color/*` with no Minecraft imports. `w_v` defaults to `COLOR_WEIGHT_VARIANCE = 0.05` and is an explicit option. Candidate ranking sorts by score ascending then lexical ID. Gradients greedily choose the lowest-score unused candidate and report shortage instead of duplicating. Dithering uses recursive power-of-two Bayer matrices and a seeded permutation-based 3D Simplex field normalized to `[-1,1]`. AO uses six cardinal neighbours of equal weight 1, excludes unknown samples from both numerator and denominator, and preserves lightness when no sample is known.
- **Engine:** `blockMap` is an optional object keyed by canonical `"x,y,z"` positions. Every key must be in bounds and every ID must be canonical and available; `blockId` remains required and is the fallback for positions without a map entry. Rollback/cancellation/undo semantics are unchanged.
- **Adapter:** Phase 3 uses only pinned stable APIs: `ModalFormData`/`ModalFormResponse.formValues`, `BlockPermutation.getAllStates`/`resolve`, `Block.setPermutation`, `Dimension.getBlock`, and existing raycast/job/structure APIs.
- **Build:** `build_pack.py` validates the palette report against `palette_db.js` (schema, count, ordering, provenance, bytes, SHA-256) and verifies the bundled script contains palette metadata. `BOOT_MARKER` is `PrismSculpt: initialized phase=3 preview`. Release mode still fails because release requirements are not documented.
