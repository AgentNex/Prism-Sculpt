# PrismSculpt Manual Playtests

Manual Android playtests for PrismSculpt (`prismsculpt:` namespace) are milestone-only and occur at the four checkpoints defined in the product specification (Section 12). Phase 3 is implemented; **Checkpoint 1 and Checkpoint 2 are now due and PENDING** - awaiting the developer's explicit Android playtest report. No playtest result is claimed.

Rules:

- Never mark a checkpoint `PASSED` without the developer's explicit report. Automated tests/BDS CI cannot prove touch ergonomics, real in-game lighting, or device performance.
- Record pass/fail and exact reproduction steps/feedback from the developer only.
- If a checkpoint is skipped, mark `WAIVED` only when the developer explicitly chooses to waive it; otherwise keep it `PENDING`.
- At each checkpoint build a fresh preview `.mcaddon` and provide a concise test card. Use a disposable Creative world with no experimental toggles.

## Status summary

| Checkpoint | Milestone | Preview build | Status | Developer report / feedback |
| --- | --- | --- | --- | --- |
| 1 | End of Phase 2 - selection and undo foundation | Phase 2 preview `.mcaddon` built (44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`) | **PENDING** (awaiting developer report) | none |
| 2 | End of Phase 3 - color workflow | Phase 3 preview `.mcaddon` built (72086 bytes, SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`) | **PENDING** (awaiting developer report) | none |
| 3 | End of Phase 4 - builder and brush workflow | not built yet | **NOT REACHED / PENDING** | none |
| 4 | End of Phase 5 - performance and release-candidate sanity | not built yet | **NOT REACHED / PENDING** | none |

## Checkpoint 1 - End of Phase 2: selection and undo foundation

- **Status:** **PENDING** — Phase 2 complete; awaiting developer's explicit Android playtest report. Never mark PASSED from automated tests or without the developer's report.
- **Preview build:** `dist/PrismSculpt.mcaddon` preview, 44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62` (Phase 2 preview; install steps in `docs/ANDROID_INSTALL.md`).
- **Ask the developer to check on Android (disposable Creative world, no experimental toggles):**
  1. Import the add-on into a fresh disposable Creative world with no experimental toggles enabled; confirm world load is not stalled/frozen by block discovery and the preview boots normally (if content logging is enabled, look for `[PrismSculpt] PrismSculpt: initialized phase=2 preview` and no discovery/script errors).
  2. Hold or use a `minecraft:stick` to open the PrismSculpt menu; confirm the seven buttons (Pos1, Pos2, Fill with `minecraft:stone`, Undo, Redo, Discovery status, Close) fit and are usable on touch.
  3. Tap Pos1 looking at a nearby block, then Pos2 looking at another nearby block (keep selected volume <=512 blocks and each axis <=64); reopen the menu and confirm the selection summary is clear.
  4. Tap Fill with `minecraft:stone` for a small selection; wait for completion and confirm blocks were placed, then tap Undo and Redo; verify the world returns to the expected state. (Optional: try Undo/Redo immediately while a fill is still running and confirm a clear refusal message rather than corruption.)
  5. Tap Discovery status and confirm counts/errors and the non-colour/`color_unverified` note are understandable; confirm there are no obvious freezes or broken UI. No palette/colour/catalogue/builder tools are expected in Phase 2.
  6. Optional safety checks: switch to Survival and confirm destructive actions are refused with a clear message; change dimension while the menu is open and confirm selection clears and the action is cancelled with an explanation.
- **Record:** pass/fail, device/Minecraft Bedrock version, exact reproduction steps, preview SHA-256, and actionable notes.
- **Developer feedback:** none yet (PENDING).

## Checkpoint 2 - End of Phase 3: color workflow

- **Status:** **PENDING** - Phase 3 implemented and locally verified; awaiting developer's explicit Android playtest report. Never mark PASSED from automated tests or without the developer's report.
- **Preview build:** `dist/PrismSculpt.mcaddon` preview, 72086 bytes, SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f` (install steps in `docs/ANDROID_INSTALL.md`).
- **Ask the developer to check (follow the documented procedure in `docs/TESTING.md`):**
  1. Open the registry-backed block catalogue in a compatible disposable test world; search by block identifier and test category/colour-status filters. Confirm entries show `color_verified`/`color_unverified`, metadata verified/unknown, category and availability.
  2. Confirm a dynamically discovered block absent from bundled verified colour data (if exposed by the test world) appears in the catalogue as `color_unverified` and is not offered by colour tools.
  3. Generate a short gradient between two verified visually different blocks; confirm `color_unverified` blocks are not offered, and that no placeholder swatch is presented as measured colour.
  4. Apply a small hue/brightness adjustment to a disposable selection; run the dithered gradient and AO shading on a small selection.
  5. Run Similar blocks and compare Shape Lock for a supported stair/slab example; confirm an unverified-family block is preserved/rejected with explanation.
  6. Undo the operations and confirm the original blocks return.
- **Ask for only actionable notes:** unexpected palette choice, visual banding, form friction, shape changes, discovery/catalogue status errors, unknown-block crashes, or undo defects.
- **Developer feedback:** none yet (PENDING).

## Checkpoint 3 - End of Phase 4: builder and brush workflow

- **Status:** NOT REACHED / PENDING (no playtest requested until Phase 4)
- **Preview build:** Phase 4 `.mcaddon` - not built yet
- **Ask the developer to check:**
  1. Open the tool menu and switch tools using the intended touch/item flow; verify the registry-backed selector/catalogue/category filters/favourites respond smoothly.
  2. Try one small operation from Tinker, Extrude/Smear/Bulldozer, and a 3D brush.
  3. Test copy/paste or a named blueprint and one transform.
  4. Choose a dynamically discovered/registered block where compatible and confirm capability checks either allow the safe operation or explain why it is unsupported; confirm no crash or silent fallback to air occurs.
  5. Check selection/brush outlines and undo.
- **Constraints:** Keep all tests inside a disposable Creative world. Collect interaction friction, catalogue sluggishness with a large block list, and any visualizer overload.
- **Developer feedback:** none yet.

## Checkpoint 4 - End of Phase 5: performance and release-candidate sanity

- **Status:** NOT REACHED / PENDING (no playtest requested until Phase 5)
- **Preview build:** Phase 5 release candidate - not built yet
- **Ask the developer to check:**
  1. Import into a disposable world with experimental toggles off.
  2. Perform a progressively larger representative brush/selection operation; do not risk important builds.
  3. Open the block catalogue/selector and search/filter through the expanded registry; confirm it stays responsive and that discovery/refresh does not stall world load or normal editing.
  4. Observe responsiveness, particle behavior, form stability, and undo reliability.
  5. Report device-side slowdowns or failures in plain language; do not ask the developer to estimate FPS unless they have a reliable counter.
- **Note:** Never invent or infer device FPS from local unit tests or BDS CI. Incorporate reported defects before Phase 6.
- **Developer feedback:** none yet.
