# Verified palette data provenance

## Source

- Dataset: **MCBlockColors** (`hhhzzzsss/MCBlockColors`)
- URL: <https://github.com/hhhzzzsss/MCBlockColors>
- Pinned commit / version: `e8b3f57cdd012ada1344d20efce4c157602ecb83` (2022-06-18)
- License: **MIT** (the repository `LICENSE` at that commit is the MIT license)
- Extraction date: **2026-12-28**
- Reproducible extraction command (run against a reviewed local checkout; the compiler itself never downloads anything):

  ```sh
  python3 tools/palette/texture_metrics.py \
    --source-dir /path/to/MCBlockColors-main \
    --config data/palette/config.json \
    --out data/palette/source_measurements.json \
    --version e8b3f57cdd012ada1344d20efce4c157602ecb83 \
    --extraction-date 2026-12-28
  python3 tools/palette/compile_palette.py --root .
  ```

- Usage notes: MCBlockColors is an MIT-licensed block-colour dataset derived from Minecraft default block models/textures. Only compact derived colour and luminance-variance measurements are checked in and shipped; texture image files and block model files are **not** shipped. Minecraft is a trademark of Mojang Synergies AB; PrismSculpt is not affiliated with or endorsed by Mojang or Microsoft.

## What is extracted

1. Source subset: block models whose `parent` is `minecraft:block/cube_all` in the pinned MCBlockColors checkout. This is the verification basis for `PaletteFlags.FULL_CUBE`; no other palette flag (`NO_GRAVITY`, `NON_INTERACTIVE`, `NO_LIGHT_EMISSION`, `HAS_FAMILY_VARIANTS`), `familyKey`, or `stateKeys` value is set for an entry unless a verified override supplies it. The shipped `data/palette/overrides.json` is currently empty.
2. Java model names are mapped to canonical Bedrock identifiers by the documented `bedrockAliases` table in `data/palette/config.json`. The substitutions copied from MCBlockColors' own extraction script (`copper_block` → waxed/weathered/oxidized variants and their cut variants), `_inventory`/`_on` suffix stripping, and skipping `structure_block*` are recorded in `source_measurements.json` under `provenance.transformationParameters`. Deterministic lexical ordering resolves duplicate canonical identifiers; the first sorted model wins and duplicates are not emitted twice.
3. Each identifier was checked against a Bedrock `1.26.71.1` resource-pack `blocks.json` key union (case-normalised for legacy keys such as `seaLantern`) plus the MIT-licensed Blockpedia `data_bedrock_blocks.json` Bedrock block-name list. `minecraft:sea_lantern` is the canonical modern Bedrock identifier and appears in the Blockpedia list; the BDS resource key is the legacy camel-case spelling.
4. **Alpha handling:** pixels with alpha `>= 128` are included; pixels with alpha `< 128` are ignored. A texture with no included pixels is rejected, never defaulted. All current source textures have an opaque majority; no synthetic fallback is used.
5. **Average sRGB colour:** arithmetic mean of each included pixel's 8-bit sRGB channel, rounded to the nearest integer with halves away from zero.
6. **Texture variance / roughness `v`:** population standard deviation of linearized-sRGB relative luminance over included pixels:

   ```text
   Y = 0.2126 * linear(R) + 0.7152 * linear(G) + 0.0722 * linear(B)
   linear(c) = c / 12.92                    if c <= 0.04045
             = ((c + 0.055) / 1.055) ^ 2.4 otherwise
   v = sqrt(mean((Y - mean(Y))^2))          clipped to [0, 1]
   ```

   Values are rounded to 4 decimal places, halves away from zero. `v` is a luminance-roughness statistic, not an Oklab colour variance.
7. The compiler converts verified sRGB to HSV (H in degrees `[0, 360)`, S/V in `[0, 1]`) and Oklab (standard linear-sRGB transform), round-trips the rounded HSV back to sRGB bytes and rejects the build if it does not reproduce the verified source sRGB exactly. Oklab is rounded to 6 decimals and HSV to 4 decimals. Entries are sorted lexicographically by canonical block identifier.

## Shipped data

- `data/palette/source_measurements.json` — checked-in derived measurements with per-record source texture name, sRGB, variance, flags, and full provenance/transformation parameters. This is the auditable input to the compiler.
- `data/palette/config.json` — deterministic target count, rounding, alias table, and paths.
- `data/palette/overrides.json` — explicit verified overrides only; currently empty. Any override must carry its own `source`, `version`, `license`, and `measurementMethod` provenance and passes the same schema/range validation.
- `src/color/palette_db.js` and `.d.ts` — generated, deep-frozen runtime **verified colour database only**. It is not a list of currently available blocks; the runtime registry is separate and is never merged into or allowed to mutate this database.
- `data/palette/palette-report.json` — schema/version/provenance, flag counts, exact entry count, shortfall, canonical entries SHA-256, output file SHA-256 and byte size. `python3 tools/palette/compile_palette.py --root . --check` verifies deterministic reproduction.

## Count and shortfall (reported, not hidden)

- Verified entries generated: **221**.
- Source-brief goal: **500+**.
- Shortfall: **279** entries.
- Reason: the pinned MIT source contains 230 `cube_all` models. Excluding 5 `structure_block*` models and collapsing duplicate canonical IDs (`redstone_lamp`/`redstone_lamp_on`, `frosted_ice_0..3` → `frosted_ice`) yields 221 unique verified canonical Bedrock identifiers; every one has a verified texture measurement. The source does not contain 500 distinct verified full-cube blocks with a per-texture luminance-variance measurement under a compatible license. No entries, colours, variances, family keys, or state keys were invented to reach the target. Other candidate datasets inspected either lacked variance measurements or lacked a clear texture license, so they were not merged in.

## Offline and immutability guarantees

- No runtime or build-time network access is used by the palette compiler or runtime bundle. There is no remote colour-data update mechanism and no remote colour delivery claim; the architecture is versioned for future extension only.
- `PALETTE_ENTRIES` and its nested arrays/objects, plus `PALETTE_METADATA`, are deep-frozen at module initialization. Runtime discovery and the registry hold read-only lookups keyed by canonical identifier and never mutate the compiled database.
