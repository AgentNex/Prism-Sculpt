# PrismSculpt on Android (Termux build, export, and install)

This guide covers building PrismSculpt from Termux on Android, locating the `.mcaddon`, importing it into Minecraft Bedrock on Android, and running it in a disposable Creative world.

> **Phase 1 preview notice:** The Phase 1 add-on is a **minimal preview only**. It logs a single startup marker (`PrismSculpt: initialized phase=1 preview`) and has **no editing UI yet** — no tools, custom items, menus, runtime block registry/catalogue, or world edits. Importing it and seeing no new items or screens is expected behavior. See `docs/TOOL_REFERENCE.md` and `.agent-state/PROGRESS.md`.

Status note: Phase 1 (Wave 1) is complete. The build script and source files referenced below exist, the local verification gate passed, and the preview artifact `dist/PrismSculpt.mcaddon` (13386 bytes, SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`) was built and verified by GitHub Actions/BDS CI. See `.agent-state/TEST_RESULTS.md` for exact evidence and `.agent-state/PROGRESS.md` for Phase 2 status (not authorized yet).

## 1. Build from Termux

From the repository root (for example `~/PrismSculpt`):

```sh
cd ~/PrismSculpt
npm ci                                      # install exact pinned dev/runtime deps (first time, or after lockfile changes)
python3 -m pip install -r requirements-dev.txt   # pytest==9.2.0 (first time)
python3 build_pack.py                       # canonical build; defaults to --mode preview
```

- `python3 build_pack.py --mode preview` is equivalent to the default. Always use preview mode in Phase 1.
- `python3 build_pack.py --mode release` fails clearly in Phase 1 and must not be used; Phase 1 output is never a release.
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

## 5. Enable in a disposable Creative world

Always use a **new, disposable Creative world** for preview testing. Never test preview builds in a world you care about, and do not run destructive experiments.

1. In Minecraft Bedrock, create a **new world**: choose **Creative** game mode and any flat/superflat preset you like. Name it clearly as disposable (for example `PrismSculpt Test 1`).
2. In world settings, confirm **no experimental toggles are enabled**. PrismSculpt uses only stable APIs and `min_engine_version [1, 21, 90]`; no experiments should be necessary. Do not enable experiments to work around a load problem — report the problem instead.
3. Under **Add-Ons** (or Behavior Packs / Resource Packs settings), confirm **PrismSculpt BP** (Behavior Pack) and **PrismSculpt RP** (Resource Pack) are listed and active. The combined `.mcaddon` installs both; the Behavior Pack depends on the Resource Pack.
4. Create/enter the world. In the Phase 1 preview:
   - The world should load normally with **no editing tools, items, menus, or visible UI changes**.
   - If content logging is enabled, the behavior pack script logs a startup marker once: `[PrismSculpt] PrismSculpt: initialized phase=1 preview` (content depends on `console.info` in `src/adapter/bedrockApi.ts`).
   - There is no Phase 1 playtest checkpoint; the four manual checkpoints start at the end of Phase 2 (see `.agent-state/PLAYTESTS.md`).
   - Phase 1 does **not** perform block discovery or show a block catalogue. Future phases (Phase 2 registry foundation before dependent Phase 3/4 UI/colour features) are designed to discover and register newly available block types at runtime through verified stable APIs without rebuilding the add-on, keeping the runtime block registry separate from verified colour data; a discovered/registered block is not automatically colour-verified. No remote colour updates are implemented or claimed, and no experimental toggles are needed. See `docs/ARCHITECTURE.md`, `docs/DATA_SCHEMAS.md`, and `docs/TESTING.md` for the future test procedure.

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

### Build failures in Termux

- `npm ci` fails: confirm Node.js LTS (`>=24`) and npm are installed (`node --version`, `npm --version`) and `package-lock.json` is present.
- `python3 build_pack.py` reports missing local binaries: run `npm ci` first (it needs `node_modules/.bin/tsc` and `node_modules/.bin/esbuild`).
- `python3 build_pack.py --mode release` fails in Phase 1 by design: use the default preview mode.
- `python3 -m pytest` fails with missing pytest: run `python3 -m pip install -r requirements-dev.txt` (pins `pytest==9.2.0`).

### What the Phase 1 preview does not do

- It adds no player-facing tools, custom items, menus, commands, `prismsculpt:` custom identifiers, runtime block registry/catalogue, or editing features.
- It performs no block discovery, world edits, network calls, or external service calls.
- It cannot be imported into Java Edition; it targets Minecraft Bedrock stable Script API only.

### Runtime block discovery and colour data (future phases only)

- After later authorized phases, PrismSculpt is designed to discover and register newly available blocks through verified stable `BlockTypes.getAll()`/`BlockTypes.get()` without rebuilding the pack for every Minecraft content update, provided the running version exposes them through the stable API. Pinned `@minecraft/server@2.0.0` does not expose broad block capability metadata (`BlockType.id` only); unknown properties remain unknown and unsupported operations refuse safely.
- A registered block is not necessarily colour-verified. Verified colour measurements remain in the immutable compiled palette database; blocks discovered without verified records stay `color_unverified` and are excluded from colour-critical features by default. No placeholder swatch is a measured colour.
- Runtime discovery/registry and colour features are offline-only; no remote colour-data delivery, companion service, account, network API, or experimental toggle is required or claimed.
