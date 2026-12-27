# PrismSculpt Tool Reference

## Phase 2 preview: minimal stick-triggered touch menu only

Phase 2 ships a **preview-only** touch workflow. There are no custom `prismsculpt:` items, custom blocks, brushes, clipboard features, palette/colour tools, or registry-backed block catalogue yet.

### Opening the menu

- Hold or use `minecraft:stick` (item use or interact-with-block) to open the PrismSculpt `ActionFormData` menu for that player.
- The menu body shows the current Pos1/Pos2 selection (positions, size, volume) or what is missing, plus a concise discovery status line and an explicit non-colour preview note (`color_unverified`, no palette/colour features yet).
- Re-opening while a menu is already open is refused (`menu_already_open`).

### Menu actions (stable action IDs)

| Action ID | Button | What it does |
| --- | --- | --- |
| `set_pos1` | Pos1 | Distance-locked raycast (default 8 blocks, range 1-16); sets/replaces corner 1 with the targeted block location. Requires creative mode. |
| `set_pos2` | Pos2 | Same distance-locked raycast for corner 2. Requires creative mode. |
| `fill_selection` | Fill with `minecraft:stone` | Starts a bounded, sliced fill of the completed selection with `minecraft:stone`, max **512 blocks** (Phase 2 test edit). Requires creative mode; fills run as scheduled generator jobs, never as one synchronous bulk edit. |
| `undo` | Undo | Schedules restoring the previous transaction's before-snapshot through the bounded job queue. Refused while a fill is active (`fill_in_progress`). |
| `redo` | Redo | Schedules restoring the next transaction's after-snapshot through the bounded job queue. Refused while a fill is active (`fill_in_progress`). |
| `discovery_status` | Discovery status | Reports provider/registry counts and any discovery errors without blocking; notes that blocks are `color_unverified` in this preview. |
| `close` | Close | Closes the menu (cancelling the form also counts as close). |

### Safety and limitations

- **Creative gate only:** destructive actions require `gameMode === "creative"`. Pinned `@minecraft/server@2.0.0` exposes no `isOp`/operator-level API; no op check is invented. Player context (game mode and dimension) is re-read after the form closes; changing dimension while the menu is open clears the selection and cancels the action (`player_context_changed`).
- **Selection:** corners are bound to the current dimension; a dimension change clears old corners with a notice. Raycast misses, hits beyond the distance lock, missing/incomplete selections, and volumes over 512 are rejected with clear messages. The engine also enforces its default snapshot axis cap of 64 per axis; a completed selection wider than 64 on an axis is rejected by the engine when the fill starts (deferred review note: align the UI pre-check).
- **Transactions/undo:** each fill saves a Bedrock memory-structure snapshot before mutating (`world.structureManager`, `StructureSaveMode.Memory`); failures/cancellation roll back via that snapshot or preserve a recovery snapshot if rollback fails. Completed fills capture an after-snapshot and record history; history actions are refused while a fill is active. Exact memory-structure size limits are not declared in pinned 2.0.0 declarations.
- **Discovery:** starts in a deferred generator job after the startup tick, enumerates through verified stable `BlockTypes.getAll()`/`BlockTypes.get()` behind the adapter, registers descriptors in the pure runtime registry, and refuses to block world load. `BlockType.id` is the only metadata exposed in pinned 2.0.0; unknown properties stay unknown; registered blocks remain `color_unverified`.
- **Boot marker:** `PrismSculpt: initialized phase=2 preview`.
- **Stable-only:** `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, `min_engine_version [1, 21, 90]`, no experimental toggles.

### Not present in Phase 2

Palette/colour data, verified colour records, colour picker/gradient/HSV/dithering/similarity/AO features, registry-backed catalogue/selector/search/filter UI, builder tools (Tinker/Extrude/Smear/Bulldozer), brushes, clipboard/blueprints, particle visualizers, and complete touch UI are **not implemented**. `--mode release` fails until Phase 3 palette/release requirements exist. `prismsculpt:` remains reserved for future namespaced identifiers.
