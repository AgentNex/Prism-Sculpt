# PrismSculpt Testing and Verification

Status note (2026-12-27, updated at Phase 1 completion): this document defines the testing contract for the amended runtime block discovery/registry architecture. **No runtime block discovery/registry code, colour database, or discovery/colour tests exist in Phase 1**, and Phase 1 remains scaffold-only for product features. Phase 1's own automated build/test gates and GitHub Actions/BDS smoke test have PASSED (see Section 5 and `.agent-state/TEST_RESULTS.md`); Android playtests remain NOT REACHED / PENDING (`PLAYTESTS.md`). Later authorized phases implement and test the discovery/registry/colour contracts below.

## 1. Test layers

All mandatory gates from `PrismSculpt_Prompt.md` Section 10 and `AGENTS.md` apply:

1. **Static:** `tsc --noEmit` (strict TypeScript; no `any`, fake declarations, or broad `@ts-ignore`).
2. **Pure Node unit tests:** `npm run build:test` then `node --test`, with zero Minecraft imports in test targets.
3. **Python tests:** `python3 -m pytest` for palette compiler/provenance/colour-data validation, manifests/UUIDs, archive integrity, and CI helpers.
4. **BDS smoke CI:** `.github/workflows/bedrock-ci.yml` boots official pinned Linux BDS (`1.26.71.1`), mounts the built add-on in a disposable world, captures logs, and fails on scripting/manifest/startup errors. The workflow exists and observed GitHub Actions runs [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) (`phase-1`, commit `500a0a6`) and [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) (`main`) PASSED, including the BDS smoke marker check. Future CI status must always be verified from observed GitHub Actions runs (`gh run list`/`gh run watch`) recorded in `.agent-state/TEST_RESULTS.md`.
5. **Manual Android playtests:** four milestone checkpoints, including the in-game discovery/catalogue procedure in Section 3 below. Never mark a checkpoint passed without the developer's explicit report.

## 2. Required automated coverage for runtime discovery/registry (Phases 2-6)

In later authorized phases the adapter's discovery provider wraps verified stable `BlockTypes.getAll()`/`BlockTypes.get()` enumeration and safe metadata/capability probes; pure Node tests use injected fake descriptors/providers and never require a running Minecraft client or direct Minecraft imports. Exact file names may follow `PLAN.md`/the authorized phase task, but the following behaviours are required:

### Discovery and registration
- Enumerate available block identifiers through an injected adapter-shaped provider, including a synthetic block absent from the original bundled registry/palette seed.
- Register newly discovered blocks at runtime without any rebuild/republish step; assert the block becomes queryable/registered in the same process.
- Prevent duplicate registration on repeated discovery/refresh; deterministic ordering across runs; canonical-ID normalization/validation rejects malformed IDs safely.
- Identify already-registered blocks, newly discovered blocks, previously registered blocks now absent (`unavailable`), and blocks needing metadata/classification revalidation; refresh/revalidation is idempotent.
- Graceful handling of failed lookups, unavailable APIs/errors, missing/renamed blocks, and missing/invalid cached registry state (recover from fresh enumeration; cache never authoritative).
- Discovery lifecycle: incremental/bounded work, no repeated expensive full scan during normal gameplay (instrument provider call counts), and no world-load blocking in the runtime integration.

### Status separation and metadata honesty
- Orthogonal states stay independent: `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`; a newly registered block without verified metadata/colour is not `metadata_verified` or `color_verified`.
- Registration/discovery never turns an unverified block into `color_verified`; verified colour source records are immutable and never mutated by registry operations.
- Unknown metadata/classification remains explicitly `unknown`/unclassified; never infer full-cube, non-interactive, unaffected-by-gravity, safe-to-replace, or Shape-Lock compatibility from identifier or display name.
- No fabricated RGB/HSV/Oklab/roughness/variance/light-emission/other properties; placeholder UI display colours never enter colour calculations.

### Consumer gating and catalogue behaviour
- Searchable/filterable catalogue exposes registered blocks including dynamically discovered blocks; search by identifier, category filter, favourites/custom palettes, lookup by ID and verified properties work; `color_unverified`/unknown indicators are represented in the consumer-facing view.
- Colour-critical calculations (Oklab gradient, HSV/brightness/contrast remapping, dithering, similarity ranking, AO colour shading, colour-based replacement) accept only registered `color_verified` candidates with required flags/metadata and exclude `color_unverified` blocks by default.
- If an explicit fallback mode is implemented: off by default, explicitly selected/labelled as unverified/non-colour-measurement behaviour, never fabricates measurements; tests prove default exclusion and non-fabrication.
- Shape Lock/material replacement/brushes/builder tools check required verified capability/state-family metadata and fail safely with a clear reason for unknown/unsupported/unavailable blocks; no silent air edit or destructive fallback.
- Synthetic non-rebuild acceptance test: a block absent from the original bundled registry/palette is discovered/registered via the provider, appears in searchable/filterable catalogue without rebuilding the add-on, remains `color_unverified`, and is excluded from colour-critical features.

### Offline, recovery, and performance
- Offline/no-network behavior: registry/discovery/catalogue/colour features run without network access or external services; no unsupported networking/beta APIs are used. Tests should assert no network dependency and no remote-colour-update claim.
- Cache loss/corruption/invalid schema recovers cleanly from enumeration; stale entries revalidate.
- Large synthetic registry (for example 10k+ identifiers) stress/performance smoke: lookup, category/status filter, search, discovery/refresh, duplicate rejection, memory growth, and bounded incremental work remain responsive; no unbounded synchronous scan on world load.
- No regression in existing palette/building features; existing verified records behave as before.

### Required Python/build coverage
- Versioned colour-data schema/provenance/licensing/measurement-method validation when a versioned bundle is present; deterministic output/hash; duplicate/invalid IDs; range/rounding/ordering checks; never fabricate entries for blocks absent from verified data.
- Build compiles only the immutable verified colour database and static data; **never** emits a fixed runtime block list from the palette or requires a rebuild for newly discovered blocks.
- Manifest/archive allowlist/UUID/determinism tests remain green.

## 3. Documented in-game test procedure (compatible disposable world)

This is the repeatable manual procedure for developer playtests (Checkpoint 2 onwards, with supporting checks at Checkpoints 1, 3, and 4). Use only a compatible disposable Creative world; do not test in a world you care about, and never enable experimental toggles.

### Preconditions
- A fresh preview `.mcaddon` built from the authorized phase, with `min_engine_version` compatible with the installed stable Minecraft Bedrock version.
- No experimental toggles; stable API only. If content logging is available, enable it to inspect PrismSculpt logs.
- The phase report/checkpoint card identifies which features/statuses are expected to exist in that preview. Do not expect Phase 1 to have any registry/UI; Phase 1 only logs `PrismSculpt: initialized phase=1 preview`.

### Procedure
1. **World load / startup:** Import the add-on, create/enter the disposable Creative world, and confirm world loading is not stalled or frozen by block discovery/registry initialization. Check logs for the startup marker and absence of scripting/discovery errors. Repeat world reload once to confirm no duplicate-registration/error growth.
2. **Catalogue/selector availability:** Open the registry-backed block selector/searchable catalogue (when present in that phase). Search by canonical block identifier (for example a namespace:id string) and test a category filter. Confirm available blocks exposed by the running Minecraft version are listed, including any dynamically discovered block that is not in the bundled verified colour data, with clear `color_unverified`/unknown-status indicators.
3. **Dynamic block non-colour use (when supported in that phase):** Select a compatible dynamically discovered/registered block for a non-colour operation where its verified metadata/capability allows it. If metadata is unverified, confirm the operation is refused with a clear explanation rather than assuming safety. Confirm no crash, no silent air edit, and undo behaves correctly if an edit was allowed.
4. **Colour-critical exclusion:** Open a colour-critical feature (gradient, HSV/brightness/contrast remap, dithering, similarity, AO shading, or colour-based replacement, as present). Confirm `color_unverified` blocks are not offered by default, placeholder swatches are not presented as measured colour, and any explicitly labelled fallback (if implemented) is off by default and does not fabricate measurements.
5. **Verified colour flow:** Generate a short gradient between two visually different verified blocks and/or apply a small hue/brightness adjustment to a disposable selection. Confirm reasonable palette choice and undo restores the original blocks.
6. **Shape Lock / family separation:** Compare Shape Lock on/off for a supported stair/slab/wall example when available. Confirm an unverified-family/dynamically discovered block is preserved/rejected with an explanation and never flattened into an unrelated full cube.
7. **Unknown/unavailable handling:** Inspect any saved favourite/custom palette or world data referencing a block that is now unavailable/unknown (or use the phase's diagnostic/fixture mechanism if provided; do not corrupt a real world). Confirm the feature fails safely with a clear reason, does not crash, and does not fall back to air. Automated fake-provider tests remain the authoritative coverage for missing/renamed/unavailable cases.
8. **Responsiveness:** With the expanded block catalogue (and a large synthetic registry in performance phases), search/filter and open selectors; confirm no obvious freeze or sluggishness. Report device-side slowdowns in plain language; do not ask for estimated FPS unless a reliable counter exists.
9. **Offline confirmation:** Confirm discovery/registry/catalogue/colour features work with no external service/companion/network configuration; no remote colour-update prompts or claims should exist.

### Recording results
- Record developer-reported pass/fail, exact reproduction steps, device/Minecraft version, preview build SHA-256, and actionable notes in `.agent-state/PLAYTESTS.md` and `.agent-state/TEST_RESULTS.md`.
- Automated tests/BDS CI cannot prove touch ergonomics, real in-game lighting, world-load feel, or device performance; report those as manual checks, not automated passes.
- Never mark a checkpoint `PASSED` without the developer's explicit report; `WAIVED` only when the developer explicitly waives it.

## 4. Checkpoint mapping (amended)

| Checkpoint | Phase | Discovery/registry checks |
| --- | --- | --- |
| 1 | End of Phase 2 | World load not stalled by discovery; no discovery/registry errors in logs; selection/undo still works; registry foundation proven by automated tests. |
| 2 | End of Phase 3 | Full in-game procedure steps 1-6, 8-9 above: catalogue/search/filter, `color_unverified` indicators, dynamic block non-colour handling, colour-critical exclusion, Shape Lock rejection, verified gradient/HSV flow, undo. |
| 3 | End of Phase 4 | Registry-backed selector/catalogue/filters/favourites/tool material pickers and brushes; dynamically discovered block capability allow/deny with clear reason; no crash/air fallback; large-catalogue responsiveness. |
| 4 | End of Phase 5 | Large catalogue/expanded registry search/filter responsiveness; discovery/refresh does not stall world load or normal editing; offline/recovery/performance evidence reviewed. |

## 5. Current evidence status (honest)

- **Automated gates/builds:** PASSED locally on 2026-12-27 (Phase 1 Tasks 2-4 complete): `npm ci`, `npm run typecheck`, `npm run build:test`, `node --test` (10/10), `python3 -m pytest` (117 passed after the CI-found smoke-runner fixes), and two deterministic preview builds with identical SHA-256 `430104a0e8bcb1262cd5fccef0d5e91135aea696624d0b2949fad2acab041d61` (13386 bytes). Full evidence is in `.agent-state/TEST_RESULTS.md`.
- **CI/BDS:** PASSED — observed GitHub Actions `Bedrock CI` run [52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860) on `phase-1` (commit `500a0a6`) and run [52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152) on `main`, including headless BDS `1.26.71.1` smoke with the loaded `PrismSculpt BP` and observed script marker `PrismSculpt: initialized phase=1 preview`. Earlier failed runs and their fixes are recorded in `.agent-state/TEST_RESULTS.md`.
- **Playtests:** NOT REACHED / PENDING — no playtest requested; Checkpoints 1-4 remain pending. Documentation-only checks for the architecture amendment are recorded separately in `.agent-state/TEST_RESULTS.md` and are not gameplay test results.
