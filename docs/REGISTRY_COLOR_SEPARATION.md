# Phase 3 Registry / Colour Separation Report

Date: 2026-12-28. Evidence is from the local Phase 3 gate; CI/BDS for Phase 3 has not been observed yet.

## Separation contract

1. **Verified colour database** (`src/color/palette_db.js`) is immutable, build-time generated, keyed by canonical block ID, and contains 221 verified entries. It is never the list of available blocks and is never mutated by runtime discovery.
2. **Runtime block registry** (`src/blocks/*`) is populated in-game from verified stable `BlockTypes.getAll()`/`BlockTypes.get()` descriptors. A discovered block is registered immediately with orthogonal status fields.
3. Registration never implies colour verification. A block without a verified colour record is `color_unverified` and is excluded from colour math by default; it remains visible in the catalogue with an explicit indicator.
4. Unknown metadata stays `unknown`; no full-cube, gravity, interactivity, safe-replace or Shape Lock capability is inferred from an identifier or display name.

## Automated evidence

| Check | Result |
| --- | --- |
| Palette schema/count/range/ordering/hash validation | PASS (`tests/unit/color-palette.test.mjs`, `tests/python/test_palette_compiler.py`) |
| Registry integration: `minecraft:stone` verified, `custom:new_block` catalogue-visible but `color_unverified` and absent from `getColorCandidates()` | PASS |
| Runtime discovery does not mutate `PALETTE_ENTRIES` (length stays 221, IDs unchanged) | PASS |
| Synthetic non-rebuild discovery and orthogonal statuses | PASS (`tests/unit/block-registry.test.mjs`, `block-discovery.test.mjs`) |
| Large 10k synthetic registry remains responsive and bounded | PASS (`block-registry.test.mjs`) |
| Colour-critical flows exclude unverified blocks by default | PASS (palette, gradient, dithering, similarity, AO, remap, Shape Lock tests) |
| `color_unverified` catalogue indicator never becomes a measured colour | PASS (catalogue/controller tests) |
| Per-position `blockMap` fill validates bounds/IDs/availability, preserves uniform fallback, and rolls back on cancel/failure | PASS (`tests/unit/engine.test.mjs`) |
| Build validates palette report/file hashes and embeds palette metadata | PASS (`build_pack.py`, `tests/python/test_pack_builder.py`) |

## Honest limits

- 221 entries are available out of a 500 target; the shortfall is reported in the UI/build metadata and is not filled with fabricated data.
- `BlockType` in pinned `@minecraft/server@2.0.0` exposes only `id`, so most discovered blocks remain metadata-unknown and `color_unverified`.
- Shape Lock requires verified family/state metadata; unfiltered dynamically discovered blocks are refused with a reason rather than flattened to another shape.
- Manual Checkpoint 2 (in-game discovery/catalogue/colour flow) remains PENDING until the developer reports it.
