# PrismSculpt Architecture

Status note: this document records the locked architecture contract. Task 1 adds documentation and state files only; code modules and `build_pack.py` described as Phase 1 files are created by Phase 1 Tasks 2-4 (see `PLAN.md` and `.agent-state/PROGRESS.md`). Sections marked **future** are not implemented in Phase 1 and must not be advertised as available.

## 1. System overview

PrismSculpt (custom identifiers use the `prismsculpt:` namespace prefix) is a Minecraft Bedrock add-on that runs entirely inside Minecraft Bedrock using the stable Script API. It has no runtime server, network service, cloud dependency, or companion application. Development tooling (Node.js, TypeScript, esbuild, Python, pytest) is build/test-only and never ships in the `.mcaddon`.

```text
src/main.ts (minimal orchestration)
   |
   v
src/adapter/bedrockApi.ts  <-- ONLY module importing @minecraft/server(-ui)
   ^
   |  typed wrappers only
pure domain modules (src/core, src/color, src/geometry, src/tools, src/ui in later phases)
   no Minecraft imports; tested with plain Node
```

Packaging:

```text
config/pack-config.json + src/ + assets/pack_icon.png
   -> python3 build_pack.py (typecheck, esbuild bundle, manifest generation, staging, deterministic zip)
   -> dist/PrismSculpt.mcaddon + optional .mcpack files + SHA-256 sidecars + build-metadata.json
```

## 2. Adapter boundary

- `src/adapter/bedrockApi.ts` is the single authored TypeScript boundary allowed to import `@minecraft/server` or `@minecraft/server-ui`.
- It exposes small typed functions/factories rather than leaking raw engine objects across the codebase. Future phases add typed wrappers for block/permutation reads and writes, `BlockPermutation.resolve()`, dimension/height queries, `world.structureManager` save/place/create operations, `system.runJob()`/job clearing, raycasts, particle spawning, player/permission checks, item-use events, and form display.
- Defensive handling belongs at this boundary: invalid positions, unavailable dimensions, unloaded/unavailable chunks, invalid block identifiers, and player disconnects. Unknown/unloaded world data must never be silently treated as air.
- The adapter is the intended narrow compatibility boundary for future Bedrock API migrations; pure modules stay decoupled so a migration is localized.
- Phase 1 adapter surface (Task 2 contract):
  - `BOOT_MARKER = "PrismSculpt: initialized phase=1 preview"`;
  - idempotent `initializeRuntime()` that uses `system.run` once to log `[PrismSculpt] <BOOT_MARKER>`;
  - typed factory wrappers `createActionForm()` and `createModalForm()` so both stable API packages are type-checked. These factories do not create player-facing menus or UI in Phase 1.

## 3. Pure modules

Pure modules contain no Minecraft imports and are unit-tested outside Minecraft. Phase 1 (Task 2) creates only `src/core/config.ts`:

- `PRISMSCULPT_NAMESPACE = "prismsculpt"`.
- `WorkSliceConfig` and frozen `DEFAULT_WORK_SLICE_CONFIG = { x: 16, y: 16, z: 16, maxBlocksPerTick: 256 }` (also `DEFAULT_SLICE_SIZE = 16`, `DEFAULT_MAX_BLOCKS_PER_TICK = 256`).
- `validateWorkSliceConfig(input)` rejects non-integers, values `< 1`, slice volume `x*y*z > 4096`, or `maxBlocksPerTick < 1` with descriptive `Error`, returns a new frozen object, and does not mutate input.
- These values are **defaults reserved for future operation slicing, not an editing feature in Phase 1**. No block-editing operation exists in Phase 1.

Later phases add pure color math (sRGB/Oklab/HSV, gradients, dithering, similarity, ambient occlusion), pure geometry (bounds, chunk slicing, flood fill, primitives, transforms), and pure undo pointer/transaction logic under `src/color`, `src/geometry`, and `src/core` (future; not present in Phase 1).

## 4. Phase 1 shipped surface (actual)

Phase 1 builds a minimal preview add-on containing only:

- Behavior pack `PrismSculpt_BP`: generated `manifest.json` (format_version 2), `pack_icon.png`, and bundled `scripts/main.js`.
- Resource pack `PrismSculpt_RP`: generated `manifest.json` (format_version 2) and `pack_icon.png`.
- `scripts/main.js` is bundled from `src/main.ts`, which imports `initializeRuntime` from `./adapter/bedrockApi.js` and calls it once. The only runtime effect is a single startup log line containing `PrismSculpt: initialized phase=1 preview`.
- No world edits, event subscriptions, network calls, forms shown to players, particles, custom items, custom blocks, commands, or tools.

The generated archives contain exactly these entries: `PrismSculpt_BP/manifest.json`, `PrismSculpt_BP/pack_icon.png`, `PrismSculpt_BP/scripts/main.js`, `PrismSculpt_RP/manifest.json`, `PrismSculpt_RP/pack_icon.png`.

## 5. Planned job and undo flow (future - Phase 2+, NOT implemented in Phase 1)

The following is the planned design contract for later authorized waves only:

- **Job slicing:** pure generators split an operation's affected coordinates into bounded slices. Defaults are `16 x 16 x 16` logical coordinates and `maxBlocksPerTick = 256`, configurable and benchmarked later; partial edge slices and negative coordinates are handled deterministically.
- **Scheduling:** the adapter submits generator jobs through `system.runJob()` (verified present in the pinned `@minecraft/server@2.0.0` declaration) and cancels via `clearJob`. Large edits must yield between batches and never run an unbounded synchronous loop on the main tick.
- **Safety and transaction:** before mutation, permission, bounds/Y-height clamping against `Dimension.heightRange`, chunk availability, and block-count guards run. A transaction captures the pre-operation region via `world.structureManager` using `StructureSaveMode.Memory` (`saveAs`, and restore through `place`/`createEmpty` as verified in the pinned declarations). Memory undo means Bedrock's documented in-memory structure save mode, not native engine access.
- **Undo/redo:** each completed stroke/operation records a valid undo entry; failed or partial operations restore or mark state safely rather than silently losing the only snapshot. Pure undo pointer/history logic (bounded history, redo capture, new edit after undo) lives outside Minecraft imports and is unit-tested; the adapter performs snapshot save/restore.
- **Invariant:** brushes, builder tools, clipboard, and color features must all route through the shared job queue, safety checks, and undo transaction system; no feature gets a bypass path.
- **Known 2.0.0 limitation:** no operator-level player API (`isOp`) exists in `@minecraft/server@2.0.0`; future permission checks must use documented supported checks such as `Player.getGameMode() === GameMode.Creative` and record the limitation.

## 6. Palette generation path (future - Phase 3, NOT implemented in Phase 1)

Phase 1 has no palette configuration and ships no palette data (`Palette: not configured (Phase 3 work)` is the intended build summary line). No production palette values may be invented.

Planned Phase 3 path:

1. Reproducible, legally obtained vanilla texture sources or a documented curated dataset, with origin/version/date/license/transform parameters recorded in `data/palette/SOURCES.md`.
2. `tools/palette/texture_metrics.py` derives per-block luminance variance/roughness using documented sampling and alpha handling.
3. `tools/palette/compile_palette.py` compiles a deterministic `palette_db.js` from that data with schema, range, duplicate-ID, count, provenance, rounding, ordering, and hash checks. Palette entries use Oklab `[L,a,b]`, HSV (H degrees `[0,360)`, S/V `[0,1]`), variance `v`, flags bitmask, optional family key/state keys.
4. `build_pack.py` invokes palette compilation and embeds the data in the runtime bundle only when the palette is configured; `palette-config.json` and `data/palette/*` are added in that wave.
5. If verified sources cannot reach a target count, the real verified count and reason are reported; entries are never fabricated.

Runtime color features (gradients in Oklab, HSV/brightness/contrast shifting, Shape Lock, similar-block suggestions, Bayer/Simplex dithering, AO/crevice shading) are planned for Phase 3+ through the adapter and undo/job system; none exist in Phase 1.

## 7. Pack build path (Phase 1 Task 3 contract)

`python3 build_pack.py` is the single canonical build/package entry point:

1. Parse CLI options (`--mode {preview,release}` default `preview`, `--config` default `config/pack-config.json`). In Phase 1, preview is the only valid mode; release must fail clearly because palette/release requirements are not configured.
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
- No runtime network access from the add-on; only `tools/ci/*` during CI talks to official Minecraft/BDS endpoints (future Task 4).
- No secrets in source, logs, manifests, archives, state files, or docs.
- Generated output (`build/`, `dist/`) and dependencies (`node_modules/`) are never committed.
