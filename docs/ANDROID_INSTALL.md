# PrismSculpt on Android (Termux build, export, and install)

This guide covers building PrismSculpt from Termux on Android, locating the `.mcaddon`, importing it into Minecraft Bedrock on Android, and running it in a disposable Creative world.

> **Phase 2 preview notice:** The Phase 2 add-on is a **preview only**. It opens a minimal stick-triggered touch menu with Pos1/Pos2 selection, a `minecraft:stone` test fill (max 512 blocks), Undo/Redo, Discovery status, and Close. There are still no palette/colour features, block catalogue/selector, builder tools, brushes, or clipboard. See `docs/TOOL_REFERENCE.md` and `.agent-state/PROGRESS.md`.

Status note: Phase 2 (Wave 2) is complete. The build script and source files referenced below exist, the local verification gate passed (137 Node tests, 124 Python tests), and the preview artifact `dist/PrismSculpt.mcaddon` (44780 bytes, SHA-256 `5b49b00c0577d55cbec228174d46a7733f202982e3ad09c76f063be77a4e3e62`) was built deterministically. Observed Phase 2 CI/BDS runs [52141860593](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141860593) (`phase-2`) and [52141866493](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141866493) (`main`) on code-complete commit `d573df0` passed with the Phase 2 marker; details are in `.agent-state/TEST_RESULTS.md`. Checkpoint 1 is **PENDING** until the developer plays and reports; see `.agent-state/PLAYTESTS.md`.

## 1. Build from Termux

From the repository root (for example `~/PrismSculpt`):

```sh
cd ~/PrismSculpt
npm ci                                      # install exact pinned dev/runtime deps (first time, or after lockfile changes)
python3 -m pip install -r requirements-dev.txt   # pytest==9.2.0 (first time)
python3 build_pack.py                       # canonical build; defaults to --mode preview
```

- `python3 build_pack.py --mode preview` is equivalent to the default. Always use preview mode in Phase 2.
- `python3 build_pack.py --mode release` fails clearly because verified palette/release requirements are Phase 3 work; Phase 2 output is never a release.
- The build type-checks and bundles the TypeScript source, validates/generates manifests, stages only importable pack files, writes deterministic archives, reopens and validates them, and prints a summary including the SHA-256. It exits non-zero if any check fails.

Optional local checks from the repository root (same gates as README):

```sh
npm run typecheck
npm run build:test
node --test
python3 -m pytest
```

## 2. Locate and verify the artifact

The combined add-on is written to:

```text
dist/PrismSculpt.mcaddon
```

Optional separate packs and traceability files are also written in `dist/`:

- `dist/PrismSculpt_BP.mcpack` (Behavior Pack only)
- `dist/PrismSculpt_RP.mcpack` (Resource Pack only)
- `dist/PrismSculpt.mcaddon.sha256` (and matching `.mcpack.sha256` sidecars)
- `dist/build-metadata.json`

Check the file exists and inspect its hash:

```sh
ls -l dist/PrismSculpt.mcaddon
sha256sum dist/PrismSculpt.mcaddon
cat dist/PrismSculpt.mcaddon.sha256
```

To verify the sidecar automatically from the `dist/` directory:

```sh
cd dist && sha256sum -c PrismSculpt.mcaddon.sha256
```

## 3. Export to shared storage (so Android/Minecraft can see it)

Minecraft on Android imports files from shared device storage (typically `Download`), not from Termux's private home directory.

```sh
termux-setup-storage
mkdir -p /sdcard/Download
cp dist/PrismSculpt.mcaddon /sdcard/Download/PrismSculpt.mcaddon
ls -l /sdcard/Download/PrismSculpt.mcaddon
```

- `termux-setup-storage` pops an Android permission prompt; grant Termux storage access.
- If copying to an SD card fails, use internal shared storage `/sdcard/Download/` and confirm the Android Files app can see the file.
- The `.mcaddon` is a standard zip archive; do not extract it before importing.

## 4. Import on Android

1. Open the Android **Files** app (or your file manager) and go to **Downloads**.
2. Tap `PrismSculpt.mcaddon`. When prompted, choose **Open with** -> **Minecraft** (the app may be named "Minecraft" / "Minecraft Preview"; use the stable Minecraft Bedrock app matching the required engine version).
3. Minecraft should show an import/importing message and then report that the add-on was imported successfully.
4. If tapping does nothing, long-press the file, choose **Open with** -> **Minecraft**, and confirm. If Minecraft is not listed, make sure the file is on internal shared storage (`/sdcard/Download/`) and that the Files app has storage permission.

## 5. Enable in a disposable Creative world (Checkpoint 1)

Always use a **new, disposable Creative world** for preview testing. Never test preview builds in a world you care about, and do not run destructive experiments.

1. In Minecraft Bedrock, create a **new world**: choose **Creative** game mode and any flat/superflat preset you like. Name it clearly as disposable (for example `PrismSculpt Test 1`).
2. In world settings, confirm **no experimental toggles are enabled**. PrismSculpt uses only stable APIs and `min_engine_version [1, 21, 90]`; no experiments should be necessary. Do not enable experiments to work around a load problem — report the problem instead.
3. Under **Add-Ons** (or Behavior Packs / Resource Packs settings), confirm **PrismSculpt BP** (Behavior Pack) and **PrismSculpt RP** (Resource Pack) are listed and active. The combined `.mcaddon` installs both; the Behavior Pack depends on the Resource Pack.
4. Create/enter the world. In the Phase 2 preview:
   - The world should load normally and not stall/freeze while block discovery runs in the background. If content logging is enabled, the script logs `[PrismSculpt] PrismSculpt: initialized phase=2 preview` once.
   - Hold or use a `minecraft:stick` to open the PrismSculpt menu. You should see seven buttons: Pos1, Pos2, Fill with `minecraft:stone`, Undo, Redo, Discovery status, Close.
   - Tap **Pos1** looking at a block within 8 blocks, then **Pos2** looking at another nearby block (keep the total selection volume at or below 512 blocks and each axis at or below 64 for the test). The menu body shows the selection summary.
   - Open the menu again and tap **Fill with `minecraft:stone`**. The fill runs in bounded slices; wait a moment, then confirm the blocks were placed.
   - Tap **Undo** to restore the previous blocks, then **Redo** to reapply the fill. Confirm history actions are refused with a clear message if attempted while a fill is still running.
   - Tap **Discovery status** to see discovery counts/errors and the explicit non-colour/`color_unverified` note.
   - Try opening the menu in Survival mode or changing dimension while a menu is open; destructive actions should be refused with a clear message and the selection cleared on dimension change.
5. Checkpoint 1 is **PENDING**; record pass/fail, device/Minecraft version, exact reproduction steps, and notes via the card in `.agent-state/PLAYTESTS.md`. Automated tests/BDS CI cannot prove touch ergonomics or device performance.

## 6. Troubleshooting

### Storage permission / file not visible

- Run `termux-setup-storage` and grant the Android permission prompt, then check `ls /sdcard/Download`.
- In Android settings, give **Files** (and Minecraft) storage access if the Files app cannot see downloaded files.
- If `/sdcard` still fails in Termux, check Android app permissions for Termux and confirm shared storage is mounted; copy the file via another file manager if needed.
- Keep the file on internal shared storage rather than an SD card or a cloud-only folder for import.

### Import failed or Minecraft does not open the file

- Re-copy the artifact from `dist/PrismSculpt.mcaddon` and verify the SHA-256 against `dist/PrismSculpt.mcaddon.sha256`; a truncated copy will not import.
- Rebuild with `python3 build_pack.py` (a failed build must exit non-zero; do not import a partial or stale file).
- Make sure the file name ends in `.mcaddon` and was not extracted or renamed to `.zip`.
- Import the combined `PrismSculpt.mcaddon` rather than individual `.mcpack` files unless you intentionally want separate packs.
- If Minecraft says the pack already exists or is an older version, import has been done before; the updated pack should replace/deduplicate on import, or remove the old imported pack entry in Minecraft's pack settings and re-import.

### Pack does not appear / dependency warnings

- The Behavior Pack manifest depends on the Resource Pack UUID/version in the same `.mcaddon` and on `@minecraft/server` `2.0.0` and `@minecraft/server-ui` `2.0.0`. Make sure both packs came from the same build and are both present.
- `min_engine_version` is `[1, 21, 90]`. A Minecraft Bedrock build older than that will reject or not load the pack; update Minecraft Bedrock from the Play Store.
- Do **not** enable experimental toggles, beta APIs, or `@minecraft/debug-utilities` to fix loading. The add-on is stable-only; if it fails to load, capture the error and report it with the build SHA-256 rather than changing experiments.

### Menu does not open / actions are refused

- The Phase 2 trigger is `minecraft:stick` held/used in Creative mode; confirm the Behavior Pack is active in the world.
- `Pos1`/`Pos2`/Fill/Undo/Redo require Creative mode (`permission_denied` in Survival). Pinned `@minecraft/server@2.0.0` exposes no `isOp` API; do not expect operator-only permission handling.
- A selection wider than 64 blocks on any axis is rejected by the engine's default snapshot axis cap of 64 even if its volume is under 512; keep test selections small (for example 8x8x8 or less).
- If a fill is still running, Undo/Redo/clear history fail with `fill_in_progress`; wait for completion or cancellation. Constraint/limit behavior is intentional safety behavior, not a crash.
- If no block is hit within 8 blocks you get `no_hit`; hits beyond 8 blocks are rejected by the distance lock.

### Build failures in Termux

- `npm ci` fails: confirm Node.js LTS (`>=24`) and npm are installed (`node --version`, `npm --version`) and `package-lock.json` is present.
- `python3 build_pack.py` reports missing local binaries: run `npm ci` first (it needs `node_modules/.bin/tsc` and `node_modules/.bin/esbuild`).
- `python3 build_pack.py --mode release` fails in Phase 2 by design (Phase 3 palette/release work): use the default preview mode.
- `python3 -m pytest` fails with missing pytest: run `python3 -m pip install -r requirements-dev.txt` (pins `pytest==9.2.0`).

### What the Phase 2 preview does not do

- It adds no custom items/blocks or `prismsculpt:` custom content; only the `minecraft:stick` trigger and plain `ActionFormData` menu.
- It has no palette/colour data, colour picker/gradient/HSV/dithering/similarity/AO features, registry-backed catalogue/selector, builder tools, brushes, clipboard, or particle visualizers.
- It runs block discovery in the background and registers discovered blocks in memory; there is no catalogue UI to browse them yet, and registered blocks remain `color_unverified`.
- It performs no network calls or external service calls and cannot be imported into Java Edition; it targets Minecraft Bedrock stable Script API only.
