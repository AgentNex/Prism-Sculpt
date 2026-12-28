# PrismSculpt

PrismSculpt is a Bedrock-native, mobile-first creative-building and color-intelligence add-on for Minecraft Bedrock Edition, developed on Android/Termux without requiring a desktop. Its workflow goals are inspired by Java Axiom, but it is an independent implementation within the supported Bedrock Add-On sandbox; it does not copy Axiom code, assets, or branding and does not claim parity with unsupported Java/desktop capabilities. All custom identifiers use the `prismsculpt:` namespace prefix; the packs are `PrismSculpt_BP` and `PrismSculpt_RP`, and the combined artifact is `dist/PrismSculpt.mcaddon`.

## Phase 3 status (honest)

- **Public repository:** https://github.com/AgentNex/Prism-Sculpt (`origin`; GitHub slug for "Prism Sculpt"). After every authorized phase, generated/changed code and docs are pushed there and CI/CD runs through GitHub Actions. The developer-provided master prompt/workflow guide is not committed.
- **Current phase:** Phase 3 (Wave 3) - implementation and local verification complete on branch `phase-3`; Checkpoint 2 is **PENDING** and awaits the developer's Android playtest report. Phase 4 has not started.
- **What Phase 3 adds (preview only):**
  - Reproducible verified colour database `src/color/palette_db.js`: **221 verified entries**, target 500, **shortfall 279 reported honestly** (no fabricated entries). Source `MCBlockColors` (MIT, commit `e8b3f57…`), provenance/measurement method in `data/palette/SOURCES.md`; immutable at runtime.
  - Pure colour intelligence in `src/color/`: sRGB/Oklab/HSV math, palette scoring (`Score = D_oklab + w_v·|v−v_target|`, documented `w_v = 0.05`), one/two/three-stop Oklab gradients with unique selection and shortage warnings, Bayer and seeded 3D Simplex dithering, similar-block explanations, unknown-neighbour-safe ambient occlusion, HSV remapping, and Shape Lock filtering.
  - Registry-backed mobile catalogue/search/category/colour-status filters and verified-colour tool flows in the stick-triggered menu; `color_unverified` blocks stay visible in the catalogue and are excluded from colour math by default. Per-position `blockMap` fills run through the existing sliced job queue and undo history.
  - Stable adapter additions behind `src/adapter/bedrockApi.ts`: `ModalFormData` forms, block-state reads, exact permutation writes, and neighbour sampling. Boot marker: `PrismSculpt: initialized phase=3 preview`.
- **Not a release:** `python3 build_pack.py` defaults to `--mode preview`; `--mode release` still fails clearly because release versions/sign-off/distribution requirements are not documented.
- **Current task status:** Phase 3 Tasks 14-20 are implemented; local gate: **186 Node tests pass**, **132 Python tests pass**, deterministic preview build `dist/PrismSculpt.mcaddon` (72086 bytes, SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`). Always trust `.agent-state/PROGRESS.md`, `.agent-state/TEST_RESULTS.md`, and `.agent-state/HANDOFF.md` for exact live status and evidence.
- **CI:** Phase 3 GitHub Actions/BDS run [52210782696](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52210782696) (`phase-3`, commit `c6033e7`) **passed** in 42s: artifact SHA-256 matched the then-build `b53ae17a…253c9f` (71530 bytes); post-review CI passed on `phase-3` run [52212254966](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212254966) and `main` run [52212260426](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212260426) with the current `6ee02a60…434f` (72086 bytes) artifact; BDS `1.26.71.1` logged `PrismSculpt: initialized phase=3 preview`, discovery `1507/1507 ... errors 0`, and registry `221 colour verified, 1286 color_unverified`. A final docs/state commit may have a later run recorded in `.agent-state/TEST_RESULTS.md`. Previous observed Phase 2 runs [52141860593](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141860593) (`phase-2`) and [52141866493](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141866493) (`main`) passed on `d573df0`.
- **Checkpoint 2 (manual Android playtest):** **PENDING** - awaiting the developer's explicit playtest report using the procedure in `.agent-state/PLAYTESTS.md` and `docs/TESTING.md`. Automated tests/BDS cannot mark it passed.

## Target and stable-only policy

- Runtime target: Minecraft Bedrock **stable** Script API only.
- Pinned stable runtime dependencies: `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0` (manifest module dependencies `"2.0.0"`).
- `min_engine_version`: `[1, 21, 90]`; manifest `format_version`: `2`.
- No beta/preview/rc APIs, no experimental world toggles, no `@minecraft/debug-utilities`, and no runtime network calls or companion services. Everything runs inside Minecraft Bedrock after import.
- The add-on only uses capabilities verified in the pinned stable declarations; see `docs/API_COMPATIBILITY.md`.
- Runtime block discovery/registry is separate from the immutable compiled verified colour database (Phase 3). Discovered/registered blocks are not automatically colour-verified; `color_unverified` blocks are excluded from colour-critical features by default. Pinned `BlockType` exposes only `id`; no metadata/capability/colour inference is made from block IDs or names, and no remote colour-data delivery is implemented or claimed.

## Termux prerequisites and setup

The developer builds from an Android smartphone using Termux. No PC or desktop editor is required.

```sh
pkg install nodejs-lts python git
# Optional, only if you will work with GitHub CLI features:
# pkg install gh
termux-setup-storage   # grants access to shared storage (/sdcard) for exporting the .mcaddon
```

Requirements: Node.js LTS with npm (project engines `>=24`), Python 3, Git. Preflight environment observed on 2026-12-27 (not a test result): git 2.56.1, Node v24.22.3, npm 12.2.3, Python 3.14.10, pytest 9.2.0, gh 2.106.0 authenticated as `AgentNex`; public remote `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git`.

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

`python3 build_pack.py --mode preview` is equivalent to the default build. `--mode release` remains unavailable until release versions, sign-off and distribution requirements are documented.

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
├── config/pack-config.json # pack metadata; fixed UUIDs, API pins, min engine version
├── src/
│   ├── main.ts             # Phase 3 runtime wiring (palette-backed library, colour tools, discovery, fill/history jobs, stick menu)
│   ├── adapter/bedrockApi.ts  # ONLY module importing @minecraft/server(-ui)
│   ├── blocks/             # pure runtime types, discovery, registry, metadata/classification, compatibility, library
│   ├── core/               # pure config, bounds/job queue, selection, safety, transaction engine + undo history
│   ├── geometry/           # pure bounds helpers and chunk slicer
│   └── ui/                 # pure menu models and controller (no Minecraft imports)
├── tests/                  # unit/ (Node), python/ (pytest), fixtures/
├── tools/ci/               # BDS smoke runner and log inspector
├── build_pack.py           # canonical deterministic build
├── package.json, package-lock.json, tsconfig.json, tsconfig.test.json
├── pytest.ini, requirements-dev.txt
└── .github/workflows/bedrock-ci.yml
```

Phases 3-6 add `src/color`, verified palette compiler/data, registry-backed catalogue/colour UI, builder tools/brushes, and `scripts/export-android.sh` per `PLAN.md`; those paths do not exist yet.

## Bedrock sandbox limitations

PrismSculpt targets only what the stable Bedrock Script API supports on mobile:

- No native OpenGL/LWJGL floating ImGui 3D viewport, GPU ghost-mesh rendering, or drag gizmos requiring renderer access.
- No raw keyboard interception or Java-style keybind capture (including an Alt radial wheel); UI uses `ActionFormData`/`ModalFormData` and item-use interactions.
- Phase 3 UI is mobile form-driven: a `minecraft:stick`-triggered `ActionFormData` menu with selection, quick fill, undo/redo, discovery status, a searchable/filterable block catalogue, and colour tools (gradient, HSV shift, similar blocks, dithered gradient, AO shading, Shape Lock reports) through `ModalFormData`. Builder tools/brushes/clipboard UI remain later-phase work.
- Forms are submit-driven: no live world mutation while a form is open. Player context (creative mode/dimension) is revalidated after the menu closes; starting a fill interrupts nothing else but history actions are refused (`fill_in_progress`) while a fill is active.
- Runtime `BlockType` metadata is limited to `id` in pinned 2.0.0: no broad cube/safe-replace/state-family metadata; unknown properties remain unknown. Discovered blocks are `color_unverified` and excluded from colour-critical features by default.
- Memory-structure size limits are not declared in pinned 2.0.0; the quick fill caps at 512 blocks and colour tool fills at 4096 blocks with snapshot axis cap 64 in the engine.
- No operator-level player API (`isOp`/op-level check) exists in `@minecraft/server@2.0.0`; destructive actions use the documented creative-mode gate (`gameMode === "creative"`).
- No runtime network access, external services, cloud dependency, companion app, or remote colour-data delivery. Palette values come only from the documented verified source; no values are invented.
- Desktop/Java-only capabilities are out of scope, and the add-on never claims parity with Java Axiom.

## Phase workflow

PrismSculpt is delivered in six phase-gated waves: Phase 1 scaffold/compiler/tests/CI foundation, Phase 2 adapter/safe execution engine/memory undo/selection plus runtime block-registry foundation, Phase 3 verified palette compiler + registry-backed catalogue/color intelligence (default `color_unverified` exclusion), Phase 4 builder tools/brushes/clipboard/complete registry-backed touch UI, Phase 5 performance/hardening, and Phase 6 final release and Android export. Phases 1-3 are implemented; Phase 3 awaits Checkpoint 2, and Phase 4 has not started.

- Read `AGENTS.md`, `PLAN.md`, and `.agent-state/HANDOFF.md` before any work.
- One explicit developer `CONTINUE` authorizes exactly one next wave; after that wave's verification, report, state update, and commit, the agent stops and waits.
- Manual Android playtest checkpoints occur only at milestone ends (Phases 2-5) and are never marked passed without a developer report; see `.agent-state/PLAYTESTS.md`.
- For Android build/export/import steps, see `docs/ANDROID_INSTALL.md`; for runtime discovery/catalogue architecture and test procedures, see `docs/DATA_SCHEMAS.md` and `docs/TESTING.md`.
