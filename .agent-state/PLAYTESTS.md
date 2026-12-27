# PrismSculpt Manual Playtests

Manual Android playtests for PrismSculpt (`prismsculpt:` namespace) are milestone-only and occur at the four checkpoints defined in the product specification (Section 12). **No playtest has been requested yet**: Checkpoint 1 is due at the end of Phase 2, and Phase 2 is not authorized yet.

Rules:

- Never mark a checkpoint `PASSED` without the developer's explicit report. Automated tests/BDS CI cannot prove touch ergonomics, real in-game lighting, or device performance.
- Record pass/fail and exact reproduction steps/feedback from the developer only.
- If a checkpoint is skipped, mark `WAIVED` only when the developer explicitly chooses to waive it; otherwise keep it `PENDING`.
- At each checkpoint build a fresh preview `.mcaddon` and provide a concise test card. Use a disposable Creative world with no experimental toggles.

## Status summary

| Checkpoint | Milestone | Preview build | Status | Developer report / feedback |
| --- | --- | --- | --- | --- |
| 1 | End of Phase 2 - selection and undo foundation | not built yet | **NOT REACHED / PENDING** | none |
| 2 | End of Phase 3 - color workflow | not built yet | **NOT REACHED / PENDING** | none |
| 3 | End of Phase 4 - builder and brush workflow | not built yet | **NOT REACHED / PENDING** | none |
| 4 | End of Phase 5 - performance and release-candidate sanity | not built yet | **NOT REACHED / PENDING** | none |

## Checkpoint 1 - End of Phase 2: selection and undo foundation

- **Status:** NOT REACHED / PENDING (no playtest requested until Phase 2)
- **Preview build:** Phase 2 `.mcaddon` - not built yet
- **Ask the developer to check on Android:**
  1. Import the add-on into a disposable Creative world with no experimental toggles enabled.
  2. Confirm the tools/menus open and Pos1/Pos2 selection is understandable on touch.
  3. Perform a small supported edit, then Undo and Redo; verify the world returns to the expected state.
  4. Confirm no obvious freeze or broken UI occurs.
- **Record:** pass/fail and exact reproduction steps.
- **Developer feedback:** none yet.

## Checkpoint 2 - End of Phase 3: color workflow

- **Status:** NOT REACHED / PENDING (no playtest requested until Phase 3)
- **Preview build:** Phase 3 `.mcaddon` - not built yet
- **Ask the developer to check:**
  1. Generate a short gradient between two visually different blocks.
  2. Apply a hue/brightness adjustment to a small disposable selection.
  3. Compare Shape Lock on/off for a supported stair/slab/wall example when available.
  4. Undo the operation and inspect whether the original blocks return.
- **Ask for only actionable notes:** unexpected palette choice, visual banding, form friction, shape changes, or undo defects.
- **Developer feedback:** none yet.

## Checkpoint 3 - End of Phase 4: builder and brush workflow

- **Status:** NOT REACHED / PENDING (no playtest requested until Phase 4)
- **Preview build:** Phase 4 `.mcaddon` - not built yet
- **Ask the developer to check:**
  1. Open the tool menu and switch tools using the intended touch/item flow.
  2. Try one small operation from Tinker, Extrude/Smear/Bulldozer, and a 3D brush.
  3. Test copy/paste or a named blueprint and one transform.
  4. Check selection/brush outlines and undo.
- **Constraints:** Keep all tests inside a disposable Creative world. Collect interaction friction and any visualizer overload.
- **Developer feedback:** none yet.

## Checkpoint 4 - End of Phase 5: performance and release-candidate sanity

- **Status:** NOT REACHED / PENDING (no playtest requested until Phase 5)
- **Preview build:** Phase 5 release candidate - not built yet
- **Ask the developer to check:**
  1. Import into a disposable world with experimental toggles off.
  2. Perform a progressively larger representative brush/selection operation; do not risk important builds.
  3. Observe responsiveness, particle behavior, form stability, and undo reliability.
  4. Report device-side slowdowns or failures in plain language; do not ask the developer to estimate FPS unless they have a reliable counter.
- **Note:** Never invent or infer device FPS from local unit tests or BDS CI. Incorporate reported defects before Phase 6.
- **Developer feedback:** none yet.
