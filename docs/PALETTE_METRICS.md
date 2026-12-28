# Phase 3 Palette Metrics Report

Generated from `data/palette/palette-report.json` and `src/color/palette_db.js` on 2026-12-28. This report describes verified measurements only; no entry was fabricated to reach a target.

## Summary

| Metric | Value |
| --- | --- |
| Palette schema version | `1` |
| Verified entries | **221** |
| Target entries | 500 |
| Shortfall | **279** (reported, not hidden) |
| Source | `MCBlockColors` (MIT), commit `e8b3f57cdd012ada1344d20efce4c157602ecb83` |
| Extraction date | 2026-12-28 |
| Generated file | `src/color/palette_db.js` |
| File bytes | 30082 |
| Entries SHA-256 | `c7f6ff8c67e53f667476c4bf5f523638ffaf03e76c8b9e195f08596aafa81b71` |
| File SHA-256 | `8755595529a9d64571e102b36f30d0a64e5fb4b950a1dd6a09cdb1aa6850f476` |
| Flags | `FULL_CUBE` only: 221 entries; all other flags 0 |

## Why 221 and not 500

The verified source subset is `cube_all` block models with a canonical Bedrock identifier that could be verified against Bedrock `1.26.71.1` resource data (case-normalized key union) plus the Blockpedia Bedrock list. 230 models reduced to 225 after removing `structure_block*`, then 221 unique canonical IDs after collapsing duplicates (`redstone_lamp`/`redstone_lamp_on`, `frosted_ice_0..3` -> `frosted_ice`). The real verified count is reported; the project does not invent colours, families, states, flags or blocks.

## Measurement method

- Pixels with alpha >= 128 are included; all-transparent textures are rejected.
- sRGB is the per-channel arithmetic mean, rounded half away from zero.
- `v` is the population standard deviation of linearized-sRGB relative luminance `0.2126R + 0.7152G + 0.0722B`, clamped to `[0,1]`, rounded half away from zero to 4 decimals.
- Only `FULL_CUBE` is set, verified by the `cube_all` model filter. No family/state metadata is invented.

## Runtime validation

- Entries are sorted, unique, deep-frozen, and match the prompt `PaletteEntry` schema exactly (`id`, `lab`, `hsv`, `v`, `flags`, optional `familyKey`/`stateKeys`).
- `createPaletteColorSource()` reconstructs sRGB bytes from verified HSV. The reconstructed bytes match `data/palette/source_measurements.json` for all 221 records (checked in the Phase 3 gate).
- Runtime discovery never mutates the database; blocks absent from it remain `color_unverified`.
- `build_pack.py` validates the report against the generated file (schema, count, ordering, provenance, byte size, SHA-256) before bundling, and verifies palette metadata is present in the bundled script.

## Reproduce

```sh
python3 tools/palette/compile_palette.py --root . --check
python3 -m pytest tests/python/test_palette_compiler.py -q
```
