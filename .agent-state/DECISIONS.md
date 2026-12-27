# Decisions

Accepted decisions for PrismSculpt (custom identifiers use the `prismsculpt:` namespace prefix). Later changes require developer approval and an explicit recorded decision.

## D-001 - TypeScript + esbuild for all in-game logic

- **Decision:** Author all in-game logic in strict TypeScript under `src/`, bundled with local `esbuild@0.28.2` (dev-only) invoked by `build_pack.py`.
- **Rationale:** Type safety against the Bedrock declarations, a single deterministic bundling step, and no runtime dependency beyond the bundle.
- **Constraints:** Strict TypeScript settings from `PLAN.md`; no `any` to silence errors, blanket `@ts-ignore`, fake declarations, or unchecked casts. No authored game logic embedded as JavaScript strings in Python.

## D-002 - Python 3 stdlib build pipeline

- **Decision:** `python3 build_pack.py` is the single canonical build/package entry point, implemented with Python 3 standard library (pytest only for tests) and `requirements-dev.txt` pinning `pytest==9.2.0`.
- **Rationale:** Reproducible local Termux build, deterministic manifests/archive output, and a single validation/exit-code boundary.
- **Constraints:** It invokes local `tsc --noEmit` and esbuild, validates config/manifests/archive, writes deterministic zip bytes, reopens and validates the archive, writes SHA-256 sidecars and `build-metadata.json`, and exits non-zero on any failure.

## D-003 - Pinned stable API 2.0.0

- **Decision:** Pin `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0` exactly (no `^`/`~`), with manifest module dependencies `"2.0.0"` and dev pin `@minecraft/vanilla-data@1.21.90`.
- **Rationale:** Stable-only contract verified on the npm registry and in installed declarations during preflight; fixes the adapter boundary against a known declaration set.
- **Constraints:** No beta/preview/rc versions, experimental toggles, or `@minecraft/debug-utilities`. Any incompatibility follows the compatibility stop rule and requires developer approval.

## D-004 - Minimum engine `[1, 21, 90]`

- **Decision:** `min_engine_version` is `[1, 21, 90]` in generated manifests and `config/pack-config.json`.
- **Rationale:** Official Mojang Creator Tools `add-script` mapping places `@minecraft/server` 2.0.0 first in Minecraft `1.21.90`.

## D-005 - `phase-1` branch in a new repository; no worktree

- **Decision:** Work on branch `phase-1` in the existing new repository at `/data/data/com.termux/files/home/PrismSculpt`; do not create a Git worktree.
- **Rationale:** The repository was newly initialized with no prior PrismSculpt work (`main` base commit `9a7d63a` contains only `PLAN.md` and `assets/pack_icon.png`), so there is no existing work to isolate from. No Git remote is configured; creating/configuring one requires explicit developer approval.

## D-006 - Default build mode is preview

- **Decision:** `python3 build_pack.py` defaults to `--mode preview`; preview is the only valid mode in Phase 1. `--mode release` must fail clearly until palette/release requirements are configured.
- **Rationale:** Phase 1 ships only a scaffold and minimal preview; never label preview output as release.

## D-007 - Palette compilation deferred to Phase 3

- **Decision:** Phase 1 has no palette config, no palette data, and no `palette_db.js`; the build reports `Palette: not configured (Phase 3 work)`. Palette compiler/data work is deferred to Phase 3.
- **Rationale:** Product spec forbids invented palette values and sequences palette provenance/compilation into Phase 3. `config/palette-config.json` and `data/palette/*` are Phase 3 additions.

## D-008 - Phase-gated single-wave authorization

- **Decision:** Only Phase 1 / Wave 1 is authorized in the current run. One explicit `CONTINUE` authorizes exactly one next wave. Feedback/review messages do not advance phases. No Phase 2+ gameplay (job queue, undo, raycast, tools, palette, forms workflow, brushes, clipboard) is implemented in Phase 1.
- **Rationale:** Required by the developer prompt's phase-gate contract. Verification, state updates, OpenCode-MEM update, phase report, and stop are required at each phase boundary.

## Preflight reference facts (not decisions)

- Verified 2026-12-27: git 2.56.1, Node v24.22.3, npm 12.2.3, Python 3.14.10, pytest 9.0.2 installed (project pins 9.2.0 to install), gh 2.106.0 authenticated as `AgentNex`; no Git remote configured.
- BDS pinned version `1.26.71.1` per official download links endpoint.
- `assets/pack_icon.png` is committed on the base commit and must remain untouched; `PLAN.md` is the controller-maintained plan and must remain untouched by Task 1.
