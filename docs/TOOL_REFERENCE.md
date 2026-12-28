# PrismSculpt Tool Reference

## Phase 3 preview: registry-backed catalogue and verified-colour tools

Phase 3 ships a **preview-only** touch workflow. There are no custom `prismsculpt:` items, custom blocks, builder tools, brushes, clipboard features, or particle visualizers yet.

### Opening the menu

- Hold or use `minecraft:stick` (item use or interact-with-block) to open the PrismSculpt `ActionFormData` menu for that player.
- The menu body shows the current Pos1/Pos2 selection (positions, size, volume) or what is missing, a concise discovery status, verified-palette counts, and the `color_unverified` exclusion note.
- Re-opening while a menu is already open is refused (`menu_already_open`).

### Menu actions (stable action IDs)

| Action ID | Button | What it does |
| --- | --- | --- |
| `set_pos1` | Pos1 | Distance-locked raycast (default 8 blocks, range 1-16); sets/replaces corner 1 with the targeted block location. Requires creative mode. |
| `set_pos2` | Pos2 | Same distance-locked raycast for corner 2. Requires creative mode. |
| `fill_selection` | Quick fill | Starts a bounded, sliced fill of the completed selection with `minecraft:stone`, max **512 blocks**. Requires creative mode; fills run as scheduled generator jobs. |
| `undo` | Undo | Schedules restoring the previous transaction's before-snapshot through the bounded job queue. Refused while a fill is active (`fill_in_progress`). |
| `redo` | Redo | Schedules restoring the next transaction's after-snapshot through the bounded job queue. Refused while a fill is active (`fill_in_progress`). |
| `discovery_status` | Discovery status | Reports provider/registry counts and any discovery errors without blocking. |
| `block_catalogue` | Block catalogue | Opens a `ModalFormData` search by identifier with category, colour-status and result-limit filters. Results mark `color_verified`/`color_unverified`, metadata verified/unknown, category and availability. |
| `color_tools` | Colour tools | Opens a `ModalFormData` colour workflow. Tools: Gradient, HSV shift, Similar blocks, Dithered gradient, AO shading, Shape Lock. Fill tools write a bounded per-position `blockMap` through the shared job/undo engine; report tools never edit. |
| `close` | Close | Closes the menu (cancelling the form also counts as close). |

### Colour tools

- **Gradient:** one/two/three-stop Oklab interpolation, unique greedy candidate selection, shortage warning, distributed across the selection's longest axis.
- **HSV shift:** hue wrap (-180..+180), saturation scale, brightness offset, contrast; remaps to the nearest verified candidate.
- **Similar blocks:** explainable Oklab distance + variance difference; report only.
- **Dithered gradient:** Bayer ordered dithering for linear/radial modes and seeded 3D Simplex noise for 3D mode; deterministic for the same inputs/seed.
- **AO shading:** samples six cardinal neighbours through the adapter; unknown/unloaded samples are excluded, never treated as air; shades lightness and remaps to a verified candidate.
- **Shape Lock:** filters to candidates with verified matching family and state keys; unverified metadata is refused with a reason.

### Safety and limitations

- **Creative gate only:** destructive actions require `gameMode === "creative"`. Pinned `@minecraft/server@2.0.0` exposes no `isOp`/operator-level API; no op check is invented. Player context is re-read after the form closes.
- **Selection:** corners are bound to the current dimension; a dimension change clears old corners with a notice. Quick fill is capped at 512 blocks; colour-tool fills at 4096 blocks, with the engine's 64-per-axis snapshot cap still applying.
- **Transactions/undo:** each fill saves a Bedrock memory-structure snapshot before mutating; failures/cancellation roll back via that snapshot or preserve a recovery snapshot if rollback fails. Completed fills capture an after-snapshot and record history; history actions are refused while a fill is active.
- **Verified colour:** the palette has 221 verified entries (target 500; shortfall 279 honestly reported). Only `color_verified` registered blocks enter colour math; `color_unverified` blocks remain catalogue-visible with an explicit indicator.
- **Discovery:** deferred bounded generator job; `BlockType.id` is the only metadata exposed in pinned 2.0.0, so unknown properties stay unknown.
- **Boot marker:** `PrismSculpt: initialized phase=3 preview`.
- **Stable-only:** `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, `min_engine_version [1, 21, 90]`, no experimental toggles.

### Not present in Phase 3

Builder tools (Tinker/Extrude/Smear/Bulldozer), brushes, clipboard/blueprints, particle visualizers, and the complete touch UI are **not implemented**. `--mode release` still fails because release requirements are not documented. `prismsculpt:` remains reserved for future namespaced identifiers.
