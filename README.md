# PrismSculpt

PrismSculpt is a Bedrock-native, mobile-first creative-building and color-intelligence add-on for Minecraft Bedrock Edition, developed on Android/Termux without requiring a desktop. Its workflow goals are inspired by Java Axiom, but it is an independent implementation within the supported Bedrock Add-On sandbox; it does not copy Axiom code, assets, or branding and does not claim parity with unsupported Java/desktop capabilities. All custom identifiers use the `prismsculpt:` namespace prefix; the packs are `PrismSculpt_BP` and `PrismSculpt_RP`, and the combined artifact is `dist/PrismSculpt.mcaddon`.

## Phase 1 status (honest)

- **Public repository:** https://github.com/AgentNex/Prism-Sculpt (`origin`; GitHub slug for "Prism Sculpt"). After every authorized phase, generated/changed code and docs are pushed there and CI/CD runs through GitHub Actions when the workflow exists. The developer-provided master prompt/workflow guide is not committed.
- **Current phase:** Phase 1 (Wave 1) - **COMPLETE** on branch `phase-1` (also pushed to `main`); Phase 2 is **not authorized** and awaits an explicit developer `CONTINUE`.
- **Phase 1 scope:** repository scaffold, type-safe TypeScript/esbuild compiler path, deterministic Python pack builder, local Node/Python test harnesses, and the GitHub Actions/BDS CI foundation. The 2026-12-27 architecture amendment (runtime block discovery/self-expanding registry separate from verified colour data) is synced into docs/state only; its implementation is not part of Phase 1.
- **What Phase 1 ships:** a scaffold plus a **minimal preview add-on only**. There are **no editing tools yet** — no player-facing tools, custom items, forms/menus, brushes, clipboard, runtime block registry/catalogue, or palette features. The preview behavior pack only logs a single startup marker, `PrismSculpt: initialized phase=1 preview`, once at world start.
- **Not a release:** `python3 build_pack.py` defaults to `--mode preview`; `--mode release` fails clearly in Phase 1 because palette/release requirements are not configured yet.
- **Current task status:** Phase 1 Tasks 1-4 are **DONE**. Local Node/Python tests and the deterministic preview build passed; `dist/PrismSculpt.mcaddon` was built (13386 bytes, SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61`). Always trust `.agent-state/PROGRESS.md`, `.agent-state/TEST_RESULTS.md`, and `.agent-state/HANDOFF.md` for exact live status and evidence.
- **CI:** `.github/workflows/bedrock-ci.yml` exists and the observed GitHub Actions run `Bedrock CI` passed on `phase-1` for commit `500a0a6` ([run 52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860)) and on `main` ([run 52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152)), including the headless BDS `1.26.71.1` smoke test and PrismSculpt boot-marker check. See `.agent-state/TEST_RESULTS.md` for the full CI history and earlier failed-run fixes.

## Target and stable-only policy

- Runtime target: Minecraft Bedrock **stable** Script API only.
- Pinned stable runtime dependencies: `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0` (manifest module dependencies `"2.0.0"`).
- `min_engine_version`: `[1, 21, 90]`; manifest `format_version`: `2`.
- No beta/preview/rc APIs, no experimental world toggles, no `@minecraft/debug-utilities`, and no runtime network calls or companion services. Everything runs inside Minecraft Bedrock after import.
- The add-on only uses capabilities verified in the pinned stable declarations; see `docs/API_COMPATIBILITY.md`.
- Architecture amendment (future phases, not implemented in Phase 1): PrismSculpt is designed to discover and register newly available block types at runtime via verified stable `BlockTypes.getAll()`/`BlockTypes.get()` and safe verified metadata/capability probes, without a rebuild for every Minecraft content update. The runtime block registry is separate from the immutable compiled verified colour database: registered/discovered blocks are not automatically colour-verified and colour-critical features use verified measurements only. Pinned `BlockType` exposes only `id`; no remote colour-data delivery or unsupported discovery API is claimed or implemented. See `docs/ARCHITECTURE.md`, `docs/DATA_SCHEMAS.md`, and `docs/TESTING.md`.

## Termux prerequisites and setup

The developer builds from an Android smartphone using Termux. No PC or desktop editor is required.

```sh
pkg install nodejs-lts python git
# Optional, only if you will work with GitHub CLI features:
# pkg install gh
termux-setup-storage   # grants access to shared storage (/sdcard) for exporting the .mcaddon
```

Requirements: Node.js LTS with npm (project engines `>=24`), Python 3, Git. Preflight environment observed on 2026-12-27 (not a test result): git 2.56.1, Node v24.22.3, npm 12.2.3, Python 3.14.10, pytest 9.0.2 initially observed and locally upgraded to the project pin `pytest==9.2.0`, gh 2.106.0 authenticated as `AgentNex`; after explicit developer approval the public remote `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git` is configured.

## Build and test commands (exact)

Run from the repository root:

```sh
npm ci                                      # install exact pinned deps from package-lock.json
python3 -m pip install -r requirements-dev.txt
npm run typecheck                           # tsc --noEmit
npm run build:test                          # tsc -p tsconfig.test.json -> build/test
node --test                                 # Node unit tests
python3 -m pytest                           # Python test suite
python3 build_pack.py                       # canonical build; defaults to --mode preview
git diff --check                            # whitespace/conflict check before commit
```

Aliases defined by `package.json`: `npm test` and `npm run test:node` run `npm run build:test && node --test`; `npm run build` runs `python3 build_pack.py`.

`python3 build_pack.py --mode preview` is equivalent to the default build. `--mode release` is intentionally unavailable in Phase 1.

## Output locations

| Path | Description |
| --- | --- |
| `dist/PrismSculpt.mcaddon` | Final combined importable add-on (Behavior Pack + Resource Pack) |
| `dist/PrismSculpt_BP.mcpack` | Optional separate Behavior Pack archive |
| `dist/PrismSculpt_RP.mcpack` | Optional separate Resource Pack archive |
| `dist/PrismSculpt.mcaddon.sha256` (and `.mcpack.sha256` sidecars) | SHA-256 traceability files written outside archives |
| `dist/build-metadata.json` | Deterministic build metadata (product, versions, artifacts, hashes, palette status) |
| `build/test/` | Compiled pure-module JS used by `node --test` (ignored by Git) |
| `build/bds/`, `build/bds-logs/` | Local BDS smoke work/log directories when the CI helper is run (ignored by Git) |

`node_modules/`, `build/`, `dist/`, Python caches, logs, temp files, `.env`, and `.superpowers/` are ignored by Git. Committed config, docs, and `.agent-state/` are never ignored.

## Directory overview

```text
PrismSculpt/
├── AGENTS.md               # permanent coding guardrails
├── PLAN.md                 # current wave tasks, exact values, roadmap
├── KICKOFF_PROMPT.md       # continuation-safe session instructions
├── README.md               # this file
├── .agent-state/           # durable state: state, decisions, progress, tests, blockers, playtests, handoff
├── .gitignore
├── docs/                   # ARCHITECTURE, API_COMPATIBILITY, DATA_SCHEMAS, TESTING, ANDROID_INSTALL, TOOL_REFERENCE
├── assets/pack_icon.png    # committed 128x128 pack icon (copied byte-for-byte by the builder)
├── config/                 # pack-config.json (Phase 1 Task 3)
├── src/
│   ├── main.ts             # minimal initialization entrypoint (Phase 1 Task 2)
│   ├── adapter/bedrockApi.ts  # ONLY module importing @minecraft/server(-ui)
│   └── core/config.ts      # pure slice/work config defaults and validation (Phase 1 Task 2)
│   # src/blocks/* (runtime block registry/discovery) is planned for Phase 2 foundation, not present in Phase 1
├── tests/                  # unit/ (Node), python/ (pytest), fixtures/ (Phase 1 Tasks 2-4)
├── tools/ci/               # BDS smoke runner and log inspector (Phase 1 Task 4)
├── build_pack.py           # canonical deterministic build (Phase 1 Task 3)
├── package.json, package-lock.json, tsconfig.json, tsconfig.test.json  # Phase 1 Task 2
├── pytest.ini, requirements-dev.txt  # Phase 1 Task 3
└── .github/workflows/bedrock-ci.yml  # Phase 1 Task 4
```

Later phases add `src/color`, `src/geometry`, `src/tools`, `src/ui`, `tools/palette`, `data/palette`, and `scripts/export-android.sh` as described in `PLAN.md`; those paths do not exist in Phase 1 unless created by a later wave.

## Bedrock sandbox limitations

PrismSculpt targets only what the stable Bedrock Script API supports on mobile:

- No native OpenGL/LWJGL floating ImGui 3D viewport, GPU ghost-mesh rendering, or drag gizmos requiring renderer access.
- No raw keyboard interception or Java-style keybind capture (including an Alt radial wheel); UI uses `ActionFormData`/`ModalFormData` and dedicated item-use interactions.
- Forms apply values on submit. There is no live world mutation while a `ModalFormData` slider is being dragged; editing uses a submit-driven preview/undo cycle in later phases.
- No runtime access to vanilla texture pixels; verified palette data (Phase 3) must be compiled at build time from documented, reproducible sources. No palette values are invented or shipped in Phase 1. Runtime-block registration does not create colour/roughness/variance measurements; `color_unverified` blocks are excluded from colour-critical features by default.
- Runtime block discovery exposes available block IDs through `BlockTypes.getAll()` in pinned 2.0.0, but `BlockType` provides no broad cube/safe-replace/state-family metadata; unknown properties remain unknown, and Shape Lock/material replacement/brush operations require verified metadata.
- No runtime network access, external services, cloud dependency, companion app, or remote colour-data delivery. A versioned offline-first colour-data format may be architected for future extension only; it is not implemented/claimed.
- No operator-level player API exists in `@minecraft/server` 2.0.0 (no `isOp`); later permission checks must use documented supported checks such as `Player.getGameMode() === GameMode.Creative`.
- Desktop/Java-only capabilities are out of scope, and the add-on never claims feature parity with Java Axiom.

## Phase workflow

PrismSculpt is delivered in six phase-gated waves: Phase 1 scaffold/compiler/tests/CI foundation, Phase 2 adapter/safe execution engine/memory undo/selection plus runtime block-registry foundation, Phase 3 verified palette compiler + registry-backed catalogue/color intelligence (default `color_unverified` exclusion), Phase 4 builder tools/brushes/clipboard/complete registry-backed touch UI, Phase 5 performance/hardening (including large-registry/discovery/offline/cache-recovery evidence), and Phase 6 final release and Android export. Only Phase 1 is authorized in the current run. Phase 2's runtime registry foundation must precede dependent Phase 3/4 selector/colour UI completion.

- Read `AGENTS.md`, `PLAN.md`, and `.agent-state/HANDOFF.md` before any work.
- One explicit developer `CONTINUE` authorizes exactly one next wave; after that wave's verification, report, state update, and commit, the agent stops and waits.
- Manual Android playtest checkpoints occur only at milestone ends (Phases 2-5) and are never marked passed without a developer report; see `.agent-state/PLAYTESTS.md`.
- For Android build/export/import steps, see `docs/ANDROID_INSTALL.md`; for runtime discovery/catalogue architecture and test procedures, see `docs/DATA_SCHEMAS.md` and `docs/TESTING.md`.
