# PrismSculpt API Compatibility

Verified on 2026-12-27 during preflight. PrismSculpt targets **Minecraft Bedrock stable Script API only**. Beta, preview, `rc`, experimental packages, experimental world toggles, and `@minecraft/debug-utilities` are forbidden in the add-on.

## 1. Exact pinned npm versions and registry evidence

Runtime API packages (manifest module dependencies use the exact string `"2.0.0"`):

| Package | Exact version | npm registry integrity (SRI) | Tarball |
| --- | --- | --- | --- |
| `@minecraft/server` | `2.0.0` | `sha512-X2LmT82eO0oCjOFaFgg6zoGenAUSyrG+YvIbe7/FSPj9hpMt4BtOIs7axoQUUvMx2NNbq8uEsnQadMMrDDBmUA==` | `https://registry.npmjs.org/@minecraft/server/-/server-2.0.0.tgz` |
| `@minecraft/server-ui` | `2.0.0` | `sha512-K1xFK1OEJSNfIgyRElaoxDTW/nbEqjBp1YnUdyPCs4kGDglwoXNyFz3wzMOkvT04CJXSifZGcTJeWda4C6OkXw==` | `https://registry.npmjs.org/@minecraft/server-ui/-/server-ui-2.0.0.tgz` |

Exact dev/test pins from `PLAN.md` (Task 2/3; dev-only, never shipped):

| Package / requirement | Exact version | npm registry integrity (SRI) | Tarball / note |
| --- | --- | --- | --- |
| `@minecraft/vanilla-data` | `1.21.90` | `sha512-Ca983n2C4mYWb3X+f73k4jCzxnBoxh88VQD4o8wfHbTFujpkO/RCWkvRWSE7fGBxrLF391OvRigKONGJ6SreJQ==` | `https://registry.npmjs.org/@minecraft/vanilla-data/-/vanilla-data-1.21.90.tgz` |
| `typescript` | `5.9.3` | `sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw==` | `https://registry.npmjs.org/typescript/-/typescript-5.9.3.tgz` |
| `esbuild` | `0.28.2` | `sha512-HKVLS8dvII+xoKW9kmqxbRKrnWEXfJJr/FZhhJmiqIB0e053QNYFqOBouTMO/k5sID4MvCiUCvv8b9M4h32wIA==` | `https://registry.npmjs.org/esbuild/-/esbuild-0.28.2.tgz` |
| `pytest` (Python) | `9.2.0` | n/a (PyPI; pinned in `requirements-dev.txt`) | Installed via `python3 -m pip install -r requirements-dev.txt` |

Evidence method: `npm view <package>@<version> version dist.integrity dist.tarball` was run against the default npm registry on 2026-12-27 and returned the versions, SRI strings, and tarball URLs above. Preflight also confirmed on the npm registry that `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0` are stable releases, and inspected their installed `.d.ts` declaration files. `package.json` and `package-lock.json` were created in Phase 1 Task 2 with these exact pins (no `^`/`~`), recording the same resolved integrity values in the lockfile.

No floating ranges, beta, preview, `rc`, or experimental package versions are permitted for the API packages.

## 2. Minimum engine version

- Manifest `min_engine_version`: **`[1, 21, 90]`** (written as `[1, 21, 90]` in generated manifests).
- Basis: the official Mojang Creator Tools `add-script` skill mapping states `@minecraft/server` `2.0.0` first ships in Minecraft release `1.21.90`.
- Mapping source: https://raw.githubusercontent.com/Mojang/minecraft-creator-tools/main/plugins/minecraft/skills/add-script/SKILL.md

## 3. Verified 2.0.0 declarations

The following members were inspected in the installed stable 2.0.0 declaration files during preflight and are confirmed present for planning:

- `StructureSaveMode.Memory`
- `StructureManager.saveAs`, `StructureManager.place`, `StructureManager.createEmpty`
- `system.runJob`, `system.clearJob`
- `Dimension.heightRange`
- `Dimension.getBlockFromRay`
- `spawnParticle` (dimension-level particle spawning)
- `BlockPermutation.resolve`, `BlockPermutation.getAllStates`
- `BlockTypes.getAll(): BlockType[]` (returns all available block types)
- `BlockTypes.get(typeName: string): BlockType | undefined` (returns a block type or `undefined` when unavailable)
- `BlockType.id: string` (canonical block identifier)
- `ActionFormData`
- `ModalFormData`
- `world.afterEvents.itemUse`
- `world.beforeEvents.itemUse`

Block discovery evidence (checked 2026-12-27 in the installed `@minecraft/server@2.0.0` declaration file and corroborated by Microsoft Learn stable docs): `BlockTypes.getAll()` and `BlockTypes.get()` exist, and the pinned `BlockType` exposes `id` only for the identifier/type information used by PrismSculpt; Microsoft Learn also lists `localizationKey`, but neither declaration exposes broad full-cube, safe-to-replace, gravity, interactivity, or state-family capability metadata. PrismSculpt must not assume those capabilities from `BlockType`; metadata/capability verification must come only from verified stable APIs or trusted bundled metadata, and unknown classification remains explicitly unknown. Discovery results are passed as normalized plain descriptors from `src/adapter/bedrockApi.ts` to pure `src/blocks/*` modules.

**Phase 3 implementation uses:** `BlockTypes.getAll()`/`BlockTypes.get()` + `BlockType.id` for adapter discovery descriptors; `system.run` (`scheduleRuntimeTask`), `system.runJob`/`system.clearJob` (`submitGeneratorJob`/`cancelGeneratorJob`); `StructureSaveMode.Memory` with `StructureManager.createFromWorld`/`saveAs`/`place`/`delete`/`get` for memory-structure snapshots and undo/redo; `Dimension.heightRange`/`getBlockFromRay`; block writes; `ActionFormData` and `ModalFormData` menus; `BlockPermutation.getAllStates`/`resolve` plus `Block.setPermutation` for Shape Lock state reads and exact writes; `onScreenDisplay.setActionBar`; `world.afterEvents.itemUse`/`playerInteractWithBlock` for the `minecraft:stick` trigger; and player game-mode/dimension context. Still future (not implemented): particles/visualizers, builder tools, brushes, clipboard, and complete touch UI.

## 4. Known API limitations

- **No operator-level player API in 2.0.0:** there is no `isOp` or equivalent operator-permission member on `Player` in `@minecraft/server@2.0.0`. Phase 2 permission checks use the documented supported check `Player.getGameMode() === GameMode.Creative`; do not invent an op check or silently substitute a beta API.
- **Structure operations are Script API only:** "Memory Undo" means Bedrock's documented in-memory structure save mode (`StructureSaveMode.Memory`) through `world.structureManager`; there is no direct native/C++ access.
- **Forms are submit-driven:** `ModalFormData` applies values on submit; there is no live world mutation while a slider is dragged.
- **No runtime texture pixel access:** palette values are derived at build time from documented, reproducible sources; no palette values are fabricated. The compiled verified colour database is separate from the runtime block registry: a block discoverable through `BlockTypes.getAll()` does not gain verified colour/roughness/variance/emission data, and `color_unverified` blocks are excluded from colour-critical calculations by default.
- **Limited `BlockType` metadata in 2.0.0:** enumeration gives block type availability and canonical IDs, not complete gameplay/capability metadata. Do not infer full-cube, safe-replacement, gravity, interactivity, or Shape-Lock compatibility from identifiers/display names; unsupported features must fail safely.
- **No block-discovery network path:** runtime discovery cannot use beta/experimental/undocumented APIs, unsupported networking, external services, or a companion server. No remote colour-data delivery mechanism is implemented or claimed; a versioned colour-data format may be architected only as an offline-first future extension unless a genuinely supported secure delivery mechanism is identified and approved.
- **Artifact names:** the combined preview artifact is `dist/PrismSculpt.mcaddon` (packs `PrismSculpt_BP` and `PrismSculpt_RP`, namespace prefix `prismsculpt:`). Phase 3 built and validated the preview artifact (72086 bytes, SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`) with the verified 221-entry palette embedded; release mode still fails because release requirements are not documented.
- **No operator-level check in 2.0.0:** destructive actions require the creative game-mode gate only. Player context is re-read after the async menu resolves so changed game mode/dimension cannot bypass checks.
- **Memory structure size limits:** pinned `@minecraft/server@2.0.0` declarations do not state exact maximum structure sizes; Phase 2 enforces its own edit cap (512-block test fill) and engine snapshot axis cap (64 per axis) and reports rollback/recovery-partial outcomes if a structure call fails. A selection with an axis wider than 64 is rejected by the engine even when under 512 blocks (deferred minor UX mismatch: UI pre-checks volume only).
- **Discovery cap edge case:** the deferred discovery job stops after `MAX_DISCOVERY_STEPS = 4096` bounded steps; with the default batch size this is only reachable for extremely large catalogues (>262k descriptors) and leaves the discovery session active until fixed (deferred minor).
- **Compatibility stop rule:** if a required API is unavailable, removed, or incompatible in the pinned stable versions, record the precise blocker in `.agent-state/BLOCKERS.md`, propose the smallest stable-only correction, and ask the developer before changing the locked API contract. Never silently switch to beta, a different major API, or experimental toggles.
- Any future TypeScript `skipLibCheck` use must be documented with why it is required for third-party declarations and must not hide errors in authored source.

## 5. Bedrock Dedicated Server (BDS) version

- Pinned BDS version: **`1.26.71.1`** (used by the CI smoke test; never committed to the repository).
- Official links endpoint: https://net-secondary.web.minecraft-services.net/api/v1.0/download/links returned Linux stable `bedrock-server-1.26.71.1.zip` at `https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip` during preflight on 2026-12-27.
- The CI smoke helper (`tools/ci/run_bds_smoke.py`) only resolves/downloads from that official endpoint and validates host, pinned version, filename, zip integrity, and safe extraction. The public GitHub remote `https://github.com/AgentNex/Prism-Sculpt` is configured (2026-12-27), and `.github/workflows/bedrock-ci.yml` exists. Phase 1 observed passing GitHub Actions/BDS runs [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) (`phase-1`, commit `500a0a6`) and [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) (`main`) with the phase-1 marker. Phase 2 observed passing runs [52141860593](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141860593) (`phase-2`) and [52141866493](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141866493) (`main`) on code-complete commit `d573df0`: typecheck/Node/Python/preview build passed, BDS `1.26.71.1` loaded `PrismSculpt BP` and logged `PrismSculpt: initialized phase=2 preview` and `Discovery: done (1507/1507 processed) ... errors 0`; artifact SHA-256 matched. Earlier Phase 2 runs `52141461577`/`52141467002` failed because the log parser treated the informational `errors 0` summary as a scripting error; fixed in `d573df0` with regression tests. Never claim CI passed without an observed run URL/ID and true status in `.agent-state/TEST_RESULTS.md`. Phase 3 observed passing run: [52210782696](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52210782696) (`phase-3`, `c6033e7`) with artifact SHA-256 `b53ae17a…253c9f` (pre-review); the post-review build `6ee02a60…434f` passed in `phase-3` run [52212254966](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212254966) and `main` run [52212260426](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212260426), Phase 3 marker, and registry `221 colour verified, 1286 color_unverified`; final docs/state run may be recorded later in `TEST_RESULTS.md`.

## 6. Official documentation and source links actually used

- `@minecraft/server` 2.0.0 on npm: https://www.npmjs.com/package/@minecraft/server/v/2.0.0
- `@minecraft/server-ui` 2.0.0 on npm: https://www.npmjs.com/package/@minecraft/server-ui/v/2.0.0
- Microsoft Learn stable `@minecraft/server` API reference: https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/minecraft-server?view=minecraft-bedrock-stable
- Microsoft Learn stable `BlockTypes` reference: https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blocktypes?view=minecraft-bedrock-stable
- Microsoft Learn stable `BlockType` reference: https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blocktype?view=minecraft-bedrock-stable
- Mojang Creator Tools `add-script` skill (API-to-engine version mapping): https://raw.githubusercontent.com/Mojang/minecraft-creator-tools/main/plugins/minecraft/skills/add-script/SKILL.md
- Official BDS download links endpoint: https://net-secondary.web.minecraft-services.net/api/v1.0/download/links

## 7. Preflight environment (reference only, not a test result)

Observed on 2026-12-27 in the Termux environment: git 2.56.1, Node v24.22.3, npm 12.2.3, Python 3.14.10, pytest 9.0.2 initially observed and locally upgraded to project pin 9.2.0, gh 2.106.0 authenticated as `AgentNex`; no Git remote was configured at initial preflight, and on explicit developer approval the public remote `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git` was created. No build, test suite, CI run, or playtest has been executed at the Task 1/amendment/repository-setup documentation stage; see `.agent-state/TEST_RESULTS.md`.
