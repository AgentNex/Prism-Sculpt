# PrismSculpt Architecture

Status note (updated at Phase 3 implementation, 2026-12-28): Phase 1 (scaffold/compiler/tests/CI), Phase 2 (adapter wrappers/discovery probes, runtime block-registry foundation, execution engine, selection/UI foundation), and Phase 3 (verified palette compiler, pure colour intelligence, registry-backed catalogue/colour tools, per-position fills) are implemented and locally verified per `.agent-state/TEST_RESULTS.md`. Checkpoint 2 remains PENDING. Sections marked **future** (Phase 4+ builder tools/brushes/clipboard/complete UI) are not implemented and must not be advertised as available.

## 1. System overview

PrismSculpt (custom identifiers use the `prismsculpt:` namespace prefix) is a Minecraft Bedrock add-on that runs entirely inside Minecraft Bedrock using the stable Script API. It has no runtime server, network service, cloud dependency, or companion application. Development tooling (Node.js, TypeScript, esbuild, Python, pytest) is build/test-only and never ships in the `.mcaddon`.

```text
src/main.ts (minimal orchestration)
   |
   v
src/adapter/bedrockApi.ts  <-- ONLY module importing @minecraft/server(-ui)
   ^
   |  typed wrappers only
pure domain modules (src/blocks, src/core, src/color, src/geometry, src/tools, src/ui in later phases)
   no Minecraft imports; tested with plain Node
   runtime block registry (available block existence/capabilities)
     != immutable compiled verified colour database (verified colour measurements only)
```

Packaging:

```text
config/pack-config.json + src/ + assets/pack_icon.png
   -> python3 build_pack.py (typecheck, esbuild bundle, manifest generation, staging, deterministic zip)
   -> dist/PrismSculpt.mcaddon + optional .mcpack files + SHA-256 sidecars + build-metadata.json
```

## 2. Adapter boundary

- `src/adapter/bedrockApi.ts` is the single authored TypeScript boundary allowed to import `@minecraft/server` or `@minecraft/server-ui`.
- It exposes small typed functions/factories rather than leaking raw engine objects across the codebase. Future phases add typed wrappers for block/permutation reads and writes, verified `BlockTypes.getAll()`/`BlockTypes.get()` enumeration and safe metadata/capability probes returning normalized plain descriptors/errors, `BlockPermutation.resolve()`, dimension/height queries, `world.structureManager` save/place/create operations, `system.runJob()`/job clearing, raycasts, particle spawning, player/permission checks, item-use events, and form display.
- Defensive handling belongs at this boundary: invalid positions, unavailable dimensions, unloaded/unavailable chunks, invalid block identifiers, and player disconnects. Unknown/unloaded world data must never be silently treated as air.
- The adapter is the intended narrow compatibility boundary for future Bedrock API migrations; pure modules stay decoupled so a migration is localized.
- Current adapter surface (Phase 2):
  - `BOOT_MARKER = "PrismSculpt: initialized phase=3 preview"`; idempotent `initializeRuntime()` logs `[PrismSculpt] <BOOT_MARKER>` once through `system.run` and `writeScriptLog`/runtime-validated console access (D-013).
  - Verified stable `BlockTypes.getAll()`/`BlockTypes.get()` discovery probe returning plain normalized descriptors/errors (`createBlockDiscoveryProvider()`, `lookupBlockDescriptor()`), including `BlockType.id`-only metadata limitation.
  - Dimension height range and chunk-load checks; block writes (`setBlockType`); memory-structure saves/placement/deletion (`saveMemoryStructure`, `placeMemoryStructure`, `deleteMemoryStructure`) using `StructureSaveMode.Memory` via `world.structureManager`.
  - Bounded scheduling/job wrappers (`scheduleRuntimeTask` via `system.run`, `submitGeneratorJob` via `system.runJob`, `cancelGeneratorJob` via `system.clearJob`, `logRuntimeMessage` via `writeScriptLog`).
  - Raycast selection (`raycastForSelection` with 8-block distance lock), player context (`getPlayerContext` with creative-mode/dimension data), `ActionFormData`/`ModalFormData` menu display (`showActionMenu`, `showModalForm`), action-bar messages (`sendActionBar`), and the `minecraft:stick` trigger (`subscribePrismSculptMenuTrigger` over item-use/interact events).
  - Phase 3 state/sampling wrappers: `readBlockStates` (`BlockPermutation.getAllStates`), `setBlockWithStates` (validated `BlockPermutation.resolve` + `Block.setPermutation`), and `sampleNeighborBlocks` (six cardinal inspections, unknown-safe).
  - Every engine/UI-facing operation still crosses typed wrappers; raw engine objects do not leak into pure modules.

## 3. Pure modules

Pure modules contain no Minecraft imports and are unit-tested outside Minecraft (`tsconfig.test.json` compiles them to `build/test` for plain Node):

- `src/core/config.ts`: `PRISMSCULPT_NAMESPACE = "prismsculpt"`, frozen `DEFAULT_WORK_SLICE_CONFIG = { x: 16, y: 16, z: 16, maxBlocksPerTick: 256 }`, `validateWorkSliceConfig(input)`.
- `src/blocks/{types,discovery,registry,metadata,classification,compatibility,library}.ts`: runtime block registry, incremental discovery/diffing, orthogonal status fields, conservative classification/capability gating, immutable verified-colour source consumption, cache hydration/recovery, lookup/filter/search/catalogue helpers and library facade.
- `src/geometry/bounds.ts`: bounds normalization/volume/intersection/containment, chunk keys/coverage helpers, height-range clamping, and chunk-slice partitioning.
- `src/core/jobQueue.ts`: bounded generator job queue (FIFO, per-tick step budget, cancellation, structured errors, safety-bounded `runToCompletion` for tests).
- `src/core/selection.ts`: Pos1/Pos2 selection state, dimension binding/reset, distance-lock target validation (default 8, integer 1-16).
- `src/core/safety.ts`: creative-only permission gate (no `isOp` in pinned 2.0.0), canonical block-ID checks, bounds/overflow/volume and snapshot-axis caps (default 4096 blocks / 64 per axis, callers may request smaller caps), height clamp/reject, chunk coverage, cancellation/missing-selection, capability/colour-unverified gating.
- `src/core/undo.ts`: bounded undo/redo pointer history with deterministic snapshot IDs (`prismsculpt:ps_tx_<n>_before`/`_after`), redo-branch truncation/eviction cleanup, commit-only pointer movement.
- `src/core/engine.ts`: pure `TransactionEngine` over injected ports with sliced fill generator, memory-structure before/after snapshots, rollback/recovery-partial outcomes, `fill_in_progress` guard on history operations, and bounded history job generator (`previewHistory`/`createHistoryJobGenerator`).
- `src/ui/{menus,controllers,colorWorkflows}.ts`: stable menu actions/text including catalogue and colour tools, selection controller with injected ports, creative/dimension revalidation after async menu resolution, re-entrancy guard, message-safe failure handling, and pure bounded fill-plan generation for gradient/HSV/dither/AO workflows.

Phase 3 adds pure colour math and verified palette bridging under `src/color`; Phase 4 adds tools/brushes/clipboard.

## 3.1 Runtime block discovery and self-expanding block registry (Phase 2 foundation implemented; consumers in Phases 3-4)

The 2026-12-27 architecture amendment adds a runtime, forward-compatible block library without replacing the verified colour database. **Phase 3 now implements the verified colour source, registry-backed catalogue/search/filter UI, and colour tools; builder/complete UI consumers remain Phase 4+.**

### Two separate systems

1. **Compiled verified colour database (`palette_db.js`)** — reproducible build-time data (Phase 3) and the sole authoritative source for verified colour measurements (RGB/sRGB inputs, HSV, Oklab, variance/roughness, palette flags/family/state metadata). It is immutable at runtime, contains only independently verified entries with documented provenance, and is not the complete list of available blocks. It must not contain fabricated entries or be generated as a fixed runtime block list.
2. **Runtime block registry** — a runtime-populated catalogue of block types actually exposed by the current world through verified stable APIs. Records canonical IDs, existence/registration, orthogonal verification status, supported metadata/capabilities, and conservative classification. It reads verified colour records by canonical ID without mutating the colour database.

### Adapter and pure-module boundary

- `src/adapter/bedrockApi.ts` remains the only Minecraft import boundary. Discovery probes call only verified stable APIs, normalize results to plain descriptors/errors, and expose them through an injected provider/functions.
- Implemented pure module layout: `src/blocks/types.ts`, `discovery.ts`, `registry.ts`, `metadata.ts`, `classification.ts`, `compatibility.ts`, `library.ts`. These modules have zero Minecraft imports and are tested with plain Node using fake descriptors/providers; they operationalize the status/separation/gating rules below. Phase 2 exposes discovery status text and counts only in the menu; it does not ship a catalogue/selector or colour features.
- Verified pinned-declaration evidence (`@minecraft/server@2.0.0`): `BlockTypes.get(typeName: string): BlockType | undefined`, `BlockTypes.getAll(): BlockType[]`, and `BlockType.id: string` exist. Broader full-cube/safe-replace/state-family/gravity/interactivity metadata is not exposed by the pinned `BlockType`; never invent or assume it. Verify any additional discovery/metadata API against the exact pinned declarations before use; never use beta/experimental/undocumented/internal behavior.

### Discovery, registration, and status model

- Compare enumerated IDs against the registry to identify already-registered blocks, newly discovered blocks, previously registered blocks no longer available, and blocks needing metadata/classification revalidation.
- Register new blocks at runtime without rebuilding/republishing the add-on, provided the running Minecraft version exposes them through the verified stable API. Never promise universal future-version compatibility.
- Store canonical identifiers, prevent duplicates, maintain deterministic ordering, support lookup by ID and filtering/search/category/verified-property APIs, expose a clean library/facade API to all consumers, handle malformed IDs/missing/renamed/unavailable blocks gracefully, and keep verified colour records read-only.
- State dimensions are orthogonal typed fields/states that can coexist: `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, and `unavailable`. For example: a new block is `registered` + `color_unverified` (+ metadata unknown/verified as actually established). `unsupported` means a requested feature/operation lacks a verified required capability; `unavailable` means a previously registered ID is absent from current enumeration.
- See `docs/DATA_SCHEMAS.md` for the typed schema contract.

### Colour separation and consumer gating

- Registration never implies verified colour. A newly discovered block without a verified colour record is registered immediately and shown in the selector/searchable catalogue with a clear `color_unverified` indicator; it may be used for operations whose non-colour metadata/capability requirements are verified, but never receives invented RGB/HSV/Oklab/roughness/variance/light-emission/property values.
- Colour-critical features (Oklab gradients, HSV/brightness/contrast remapping, dithering, similarity ranking, AO colour shading, colour-based palette replacement) accept only registered `color_verified` entries satisfying their required flags and exclude `color_unverified` blocks by default. Any fallback must be off by default, explicitly chosen by the user, clearly labelled as unverified/non-colour-measurement behavior, and non-fabricating. Neutral placeholder display colours are UI chrome only and never enter colour math.
- Conservative classification uses only verified metadata/capabilities or trusted bundled metadata: categories include full solid, partial, stairs/slabs, walls/fences, decorative, transparent, plants/vegetation, gravity-affected, interactive, liquid-related, and explicit unknown/unclassified. Never infer full cube, non-interactive, unaffected by gravity, safe-to-replace, or Shape-Lock compatibility from identifier/display name. Unknown stays explicitly unknown.
- The registry is the shared source for selector, searchable catalogue, category filters, favourites/custom palettes, gradient/recommender, HSV/brightness/contrast remapping, dithering, Shape Lock, material replacement, brushes, and blueprint/selection workflows. Each consumer checks relevant capability/verification status and fails safely with an actionable reason; no silent degradation into destructive or colour-critical use.

### Mobile performance, recovery, and offline colour-data extension

- Discovery is incremental, cached, and error-safe: do not block world loading with expensive scans, do not repeatedly full-scan during normal gameplay, refresh only at verified lifecycle points or explicit user/diagnostic refresh, cache lookup structures in memory, and recover if cached state is missing/stale/invalid. Persistence is optional and only via supported stable API. Large synthetic registries (for example 10k+ IDs) must keep lookup/filter/search responsive; avoid colour math for `color_unverified` blocks.
- No network/external service/companion/account dependency for discovery, registry, classification, selection, catalogue, or colour features. A versioned, independently validated colour-data format (schema/version, provenance/licensing, measurement method) may be architected as a future extension, but no remote delivery or automatic remote colour update is implemented or claimed without a genuinely supported, secure client-side mechanism and explicit developer approval.

### Phase dependencies

- **Phase 2 (foundation):** adapter discovery/metadata probes + pure `src/blocks/*` registry/discovery/classification/compatibility/library + tests must land before any dependent selector/colour/complete-UI feature is considered done. Discovery must not block world load or minimal selection/undo UI.
- **Phase 3 (colour + catalogue):** verified palette compiler + immutable `palette_db.js`; registry-backed selector/searchable catalogue/category filters showing `color_unverified`; colour-critical features exclude unverified blocks by default; dynamic-block/no-rebuild and registry/colour separation tests; in-game discovery procedure at Checkpoint 2.
- **Phase 4 (builder/UI):** all selectors/catalogues/filters/favourites/tool material pickers/brushes/tools consume the shared registry and enforce capability checks; large-catalogue responsiveness; Checkpoint 3 checks dynamically discovered blocks and capability rejection.
- **Phase 5:** large-registry/discovery/refresh/world-load/offline/cache-recovery/non-regression measurements and hardening; Checkpoint 4 checks catalogue responsiveness/discovery non-blocking.
- **Phase 6:** final acceptance verifies a block absent from the original bundled registry/palette can be discovered through the verified stable-API-shaped path, registered at runtime, exposed searchable/filterable without rebuild, remain `color_unverified`, and be excluded from colour-critical calculations; docs updated.

Automated tests and the in-game procedure are specified in `docs/TESTING.md`; Phase 2 implements and tests the discovery/registry foundation, while catalogue/colour UI, builder tools, and later-phase tests remain deliverables of the authorized later phases and are not present in Phase 2.

## 4. Phase 2 shipped surface (actual)

Phase 2 builds a preview add-on containing:

- Behavior pack `PrismSculpt_BP`: generated `manifest.json` (format_version 2), `pack_icon.png`, and bundled `scripts/main.js` (full Phase 2 runtime bundle).
- Resource pack `PrismSculpt_RP`: generated `manifest.json` (format_version 2) and `pack_icon.png`.
- `scripts/main.js` is bundled from `src/main.ts`: it bootstraps the runtime, creates the block library/discovery provider, schedules incremental discovery in a deferred bounded generator job (cap `MAX_DISCOVERY_STEPS = 4096`), creates the transaction engine and touch-UI controller, and subscribes the `minecraft:stick` menu trigger. It contains no network calls and no source map.
- At runtime a Creative player can open a seven-action `ActionFormData` menu (Pos1, Pos2, Fill with `minecraft:stone` up to 512 blocks, Undo, Redo, Discovery status, Close), select corners with an 8-block distance-locked raycast, run sliced fill jobs, and schedule undo/redo jobs through the bounded generator queue. History operations are rejected while a fill is active; player game mode/dimension are re-read after the menu resolves.
- The startup log marker is `PrismSculpt: initialized phase=2 preview`; discovery status summary is logged after the deferred discovery job and shown in the menu with the explicit non-colour/`color_unverified` note.
- No palette data, colour picker/gradient/HSV/dithering/similarity/AO features, builder tools/brushes/clipboard, catalogue/selector UI, custom items/blocks, commands, or remote services exist yet.

The generated archives contain exactly these entries: `PrismSculpt_BP/manifest.json`, `PrismSculpt_BP/pack_icon.png`, `PrismSculpt_BP/scripts/main.js`, `PrismSculpt_RP/manifest.json`, `PrismSculpt_RP/pack_icon.png`. Preview artifact at Phase 2 completion: 44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`; pack version stays `[0, 1, 0]`.

## 4A. Phase 3 shipped surface (current)

- Verified palette (`src/color/palette_db.js`): 221 entries, target 500, shortfall 279 reported; source `MCBlockColors` MIT commit `e8b3f57cdd012ada1344d20efce4c157602ecb83`; deep-frozen entries/metadata; `PaletteEntry` fields `id`, `lab` (Oklab), `hsv`, `v`, `flags`, optional `familyKey`/`stateKeys`. sRGB bytes for the verified colour source are reconstructed from verified HSV (round-trip checked by the compiler), never invented.
- Pure `src/color/{types,srgb,oklab,hsv,palette,gradient,dithering,similarity,ambientOcclusion,remap,shapeLock}.ts`: scoring with explicit `w_v = 0.05`, deterministic lexical tie-breaks, unique greedy selection with shortage warnings, piecewise 3-stop Oklab gradients, Bayer and seeded Simplex dithering, explainable similarity, unknown-safe AO, HSV remap, and Shape Lock metadata/family/state filtering.
- Registry-backed UI: searchable/filterable catalogue by identifier with explicit `color_verified`/`color_unverified`/metadata/availability indicators; modal colour tools for gradient, HSV shift, similar blocks, dithered gradient, AO shading and Shape Lock reports; colour workflows return bounded per-position `blockMap` fills dispatched through the shared job queue and undo history.
- Engine: optional validated `blockMap` overrides per position while the uniform `blockId` remains the fallback; all positions must be in bounds, canonical IDs must be available, and rollback/cancellation/history behavior is unchanged.
- Adapter: modal forms, block-state reading, exact permutation writes, neighbour sampling; all Minecraft calls remain behind `src/adapter/bedrockApi.ts`.
- Preview artifact: `dist/PrismSculpt.mcaddon` 71530 bytes SHA-256 `b53ae17afe1148fb168db6c13eea96b62e88bc2b4b787f7b14ae4bd537253c9f` (deterministic across two local builds); pack version remains `[0, 1, 0]`.

## 5. Job and undo flow (Phase 2 implemented; extended by later phases)

The following design contract is implemented in Phase 2 for fills/history and must remain the path for later features:

- **Job slicing:** pure generators split an operation's affected coordinates into bounded slices. Defaults are `16 x 16 x 16` logical coordinates and `maxBlocksPerTick = 256`, configurable and benchmarked later; partial edge slices and negative coordinates are handled deterministically.
- **Scheduling:** the adapter submits generator jobs through `system.runJob()` (verified present in the pinned `@minecraft/server@2.0.0` declaration) and cancels via `clearJob`. Large edits must yield between batches and never run an unbounded synchronous loop on the main tick.
- **Safety and transaction:** before mutation, permission, bounds/Y-height clamping against `Dimension.heightRange`, chunk availability, and block-count guards run. A transaction captures the pre-operation region via `world.structureManager` using `StructureSaveMode.Memory` (`saveAs`, and restore through `place`/`createEmpty` as verified in the pinned declarations). Memory undo means Bedrock's documented in-memory structure save mode, not native engine access.
- **Undo/redo:** each completed stroke/operation records a valid undo entry; failed or partial operations restore or mark state safely rather than silently losing the only snapshot. Pure undo pointer/history logic (bounded history, redo capture, new edit after undo) lives outside Minecraft imports and is unit-tested; the adapter performs snapshot save/restore.
- **Phase 2 implementation notes:** fill execution uses `engine.createFillJobGenerator()` wrapped by `submitGeneratorJob` after a scheduled tick; undo/redo preview in `previewHistory` and execute inside `createHistoryJobGenerator` via `submitGeneratorJob`, never synchronously in the menu handler. This prevents long menu-tick edits. History operations and `clearHistory` fail with `fill_in_progress` while a fill is active. Undo/redo restore snapshots through memory structures; exact structure size limits are not declared in pinned 2.0.0.
- **Invariant:** brushes, builder tools, clipboard, and color features must all route through the shared job queue, safety checks, and undo transaction system; no feature gets a bypass path.
- **Known 2.0.0 limitation:** no operator-level player API (`isOp`) exists in `@minecraft/server@2.0.0`; permission checks use the documented supported `Player.getGameMode() === GameMode.Creative` gate, re-read after async menu resolution (no op-level check is invented).

## 6. Palette generation path (implemented in Phase 3)

Phase 3 implements the verified palette path. The actual output is `src/color/palette_db.js` with 221 verified entries (target 500, shortfall 279), generated by `tools/palette/compile_palette.py` from documented `MCBlockColors` source measurements; provenance, license, measurement method, transformation parameters, schema version, deterministic ordering, count and SHA-256 are recorded in `data/palette/SOURCES.md`, `data/palette/palette-report.json`, and the generated metadata. `build_pack.py` validates the report against the generated file before bundling and verifies the palette metadata is embedded in `scripts/main.js`. The runtime block registry remains separate and never mutates this database.

The original Phase 3 plan (now executed) was:

1. Reproducible, legally obtained vanilla texture sources or a documented curated dataset, with origin/version/date/license/transform parameters recorded in `data/palette/SOURCES.md`.
2. `tools/palette/texture_metrics.py` derives per-block luminance variance/roughness using documented sampling and alpha handling.
3. `tools/palette/compile_palette.py` compiles a deterministic immutable `palette_db.js` from that data with schema/version, range, duplicate-ID, count, provenance, measurement-method, rounding, ordering, and hash checks. Palette entries use Oklab `[L,a,b]`, HSV (H degrees `[0,360)`, S/V `[0,1]`), variance `v`, flags bitmask, optional family key/state keys. It compiles only the verified colour database, never a fixed runtime block list and never fabricated entries for blocks absent from verified data.
4. `build_pack.py` validates the palette report/database (schema, count, ordering, provenance, byte size and SHA-256) and bundles the immutable data into `scripts/main.js`; runtime discovery still never requires rebuilding this database.
5. If verified sources cannot reach a target count, the real verified count and reason are reported; entries are never fabricated.

Runtime color features (gradients in Oklab, HSV/brightness/contrast shifting, Shape Lock, similar-block suggestions, Bayer/Simplex dithering, AO/crevice shading) are planned for Phase 3+ through the adapter and undo/job system; none exist in Phase 2. They consume the Phase 2 registry as the available-block source, accept only `color_verified` candidates satisfying capability flags, and exclude `color_unverified` blocks by default. A versioned colour-data format may be architected for future independently validated data, but no remote update/delivery mechanism is implemented or claimed. See `docs/DATA_SCHEMAS.md` and `docs/TESTING.md`.

## 7. Pack build path

`python3 build_pack.py` is the single canonical build/package entry point:

1. Parse CLI options (`--mode {preview,release}` default `preview`, `--config` default `config/pack-config.json`). Through Phase 2, preview is the only valid mode; release must fail clearly because palette/release requirements are not configured.
2. Load and validate `config/pack-config.json`: required fields, canonical UUID format, five unique UUIDs, 3-part versions, exact stable API version strings (`@minecraft/server` `"2.0.0"`, `@minecraft/server-ui` `"2.0.0"`), `minEngineVersion == [1, 21, 90]`, expected pack folder basenames without traversal, `.js` script entry, `.mcaddon`/`.mcpack` output names.
3. Verify `package.json`/`package-lock.json` pins match the config API versions and that local `node_modules/.bin/tsc` and `node_modules/.bin/esbuild` exist (error directs developer to run `npm ci`).
4. Run `node_modules/.bin/tsc --noEmit`, then bundle `src/main.ts` with local esbuild:
   `--bundle --format=esm --platform=neutral --target=es2020 --external:@minecraft/server --external:@minecraft/server-ui --log-level=warning`.
   Fail on non-zero exit with stderr. No authored game logic lives in Python.
5. Generate deterministic manifests (`ensure_ascii=False`, `indent=2`, trailing newline) from committed config:
   - both headers: `format_version: 2`, `name`, `description`, `uuid`, `version`, `min_engine_version`;
   - BP modules: data module + script module (`language: "javascript"`, `entry: "scripts/main.js"`, module version `[1, 0, 0]`);
   - RP module: resources module `[1, 0, 0]`;
   - BP dependencies in order: RP header UUID/version, `@minecraft/server` `"2.0.0"`, `@minecraft/server-ui` `"2.0.0"`.
   - UUIDs never change at build time and no timestamps/random values are embedded.
6. Stage clean temporary pack directories with `PrismSculpt_BP/{manifest.json,pack_icon.png,scripts/main.js}` and `PrismSculpt_RP/{manifest.json,pack_icon.png}`; copy `assets/pack_icon.png` byte-for-byte; assert referenced files exist and are non-empty and the bundle contains the boot marker without source maps or tests.
7. Write deterministic zip archives: sorted entry names, fixed `date_time = 1980-01-01 00:00:00`, `ZIP_DEFLATED` level 9, external mode `0644`, archive-internal prefixes `PrismSculpt_BP/` and `PrismSculpt_RP/`. Write outputs via temp-file-then-replace to avoid partial artifacts.
8. Reopen each archive, verify `testzip() is None`, no duplicate names, exact allowlist, parse and validate both manifests (schema, UUID uniqueness, module/entry consistency, dependency links, no beta versions).
9. Write `dist/PrismSculpt.mcaddon`, separate `PrismSculpt_BP.mcpack`/`PrismSculpt_RP.mcpack`, `.sha256` sidecars (`<64 lowercase hex>  <filename>\n`), and deterministic `dist/build-metadata.json`. Print a concise summary including mode, paths, byte size, pack versions, palette status, and SHA-256. Exit non-zero on any failure.
10. Reject forbidden content (`.git`, `node_modules`, `src`, tests, docs, Python tooling, logs, secrets, parent folders) by never staging it and by archive allowlist validation.

## 8. Determinism and security invariants

- Fixed UUIDs, sorted archive entries, fixed zip timestamps/permissions, no build-time random values, and reproducible SHA-256 across repeated builds of identical inputs.
- No runtime network access from the add-on; only `tools/ci/*` during CI talks to official Minecraft/BDS endpoints (`tools/ci/run_bds_smoke.py` and `.github/workflows/bedrock-ci.yml`, implemented in Phase 1 Task 4 and observed passing on GitHub Actions). Runtime block discovery/registry and colour features are strictly offline and must not depend on external services or remote colour-data delivery.
- Runtime block discovery and registration must never mutate the bundled verified colour database, fabricate measurements, or infer unsupported capability/structure compatibility.
- No secrets in source, logs, manifests, archives, state files, or docs.
- Generated output (`build/`, `dist/`) and dependencies (`node_modules/`) are never committed.
