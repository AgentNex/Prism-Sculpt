# AGENTS.md - PrismSculpt Permanent Coding Guardrails

These rules are binding for every agent session working on PrismSculpt. Read this file, `PLAN.md`, and `.agent-state/HANDOFF.md` before making any change.

## Source of truth

1. The developer-provided product specification (`PrismSculpt_Prompt.md`) is the binding product contract.
2. `PLAN.md` records the current authorized wave's atomic tasks, exact values, and Definitions of Done.
3. This file records permanent engineering guardrails.
4. `.agent-state/` records current phase, decisions, progress, test results, blockers, playtests, and handoff.

If any of these disagree, stop and reconcile the conflict with the developer; never guess or silently change the contract.

## Product identity (locked)

- Product name: **PrismSculpt**
- Namespace and prefix for all custom identifiers: **`prismsculpt:`**
- Behavior pack: folder `PrismSculpt_BP`, name `PrismSculpt BP`
- Resource pack: folder `PrismSculpt_RP`, name `PrismSculpt RP`
- Final combined artifact: `dist/PrismSculpt.mcaddon`
- Optional separate packs: `dist/PrismSculpt_BP.mcpack` and `dist/PrismSculpt_RP.mcpack`
- Pack version `[0, 1, 0]`, module version `[1, 0, 0]`, manifest `format_version: 2`.
- PrismSculpt is an independent Bedrock-native implementation inspired by the workflow goals of Java Axiom. Never copy Axiom code, assets, branding, or proprietary implementation, and never claim feature parity with unsupported desktop/Java capabilities.

## Tech and API lock

- Runtime target: Minecraft Bedrock **stable** Script API only.
- Exact runtime pins: `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0`. Manifest module dependencies use version `"2.0.0"`.
- No `-beta`, preview, `rc`, experimental package versions, experimental world toggles, `@minecraft/debug-utilities`, or runtime companion services/APIs.
- `min_engine_version` is `[1, 21, 90]`.
- Toolchain: Node.js LTS (`>=24`) and npm only (no Bun, pnpm, Yarn, or Deno); Python 3 for the deterministic build/package pipeline; TypeScript in strict mode bundled with esbuild; pytest for Python tests. Development dependencies are build/test-only and must never ship in the add-on.
- Exact dev pins from `PLAN.md` (Task 2): `@minecraft/vanilla-data@1.21.90`, `typescript@5.9.3`, `esbuild@0.28.2`; Python test pin `pytest==9.2.0` in `requirements-dev.txt`.
- No production palette values may be invented. Phase 2 still has no palette data; verified palette compilation is deferred to Phase 3.
- Runtime block discovery and the self-expanding block registry are part of the locked architecture (amendment 2026-12-27): discover available block types through verified stable Script API `BlockTypes.getAll()`/`BlockTypes.get()` and safe verified metadata/capability probes, normalize descriptors behind the adapter, and register newly available blocks at runtime without a pack rebuild/republish. The Phase 2 foundation (adapter discovery provider + pure `src/blocks/*` registry/discovery/classification/compatibility/library + deferred bounded discovery job) is implemented; registry-backed selector/catalogue/colour UI remains Phase 3-4 work.
- Verified pinned-declaration limitation: in `@minecraft/server@2.0.0`, `BlockTypes.getAll(): BlockType[]`, `BlockTypes.get(typeName: string): BlockType | undefined`, and `BlockType.id: string` exist; `BlockType` exposes no broader full-cube/safe-replace/state-family capability metadata. Never assume or invent metadata/capabilities beyond the verified stable declarations or trusted bundled metadata.
- The compiled verified colour database (`palette_db.js`) is immutable and authoritative only for verified colour measurements; the runtime block registry is a separate mutable runtime catalogue of available block types. Registration/discovery never implies verified colour and must never mutate the colour database or fabricate/derive measurements from identifiers/display names.
- No runtime network calls, external services, or distributed generation. `tools/ci/*` may contact only official Minecraft/BDS endpoints during CI, never the shipped add-on. Runtime block discovery/registry and all colour/UI features must work offline; no remote colour-data delivery mechanism is implemented or claimed without a genuinely supported, secure client-side mechanism and explicit developer approval.
- GitHub remote is configured as `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git` (public repository `https://github.com/AgentNex/Prism-Sculpt`). This remote and its visibility were explicitly approved by the developer on 2026-12-27. Never create/configure other remotes, change repository visibility, or push to a different remote without new explicit developer approval. Never commit the developer-provided `PrismSculpt_Prompt.md` or any other developer-provided prompt workflow guide to the public repository.

## Repository push, CI/CD, and memory policy (explicit developer instruction 2026-12-27)

- The public GitHub repository `AgentNex/Prism-Sculpt` is the canonical remote for all generated code and documentation. After every authorized phase (and any requested generated-code/docs update), commit and push the resulting generated/changed files to this same repository on the authorized branch, and keep `main` current when approved at phase completion. Never push ignored scratch, build outputs, dependencies, logs, secrets, or the developer-provided master prompt.
- GitHub repository naming note: GitHub repository names cannot contain spaces, so the developer-requested name "Prism Sculpt" is represented by the allowed slug `Prism-Sculpt`.
- Use GitHub Actions CI/CD for compile/typecheck/test/build/BDS verification whenever needed and whenever the workflow exists. A run is only evidence after it has actually completed and been inspected with `gh run list`/`gh run watch <RUN_ID> --exit-status`; record the run URL/ID and true status in `.agent-state/TEST_RESULTS.md`. If no workflow or run exists yet, record that accurate status and never claim CI passed.
- Update OpenCode-MEM through the `opencode-mem` MCP server at every milestone and phase boundary, and whenever repository, CI, or phase facts change. Store only verified facts, repo URL/visibility/push policy, and durable handoff state; never store secrets. `.agent-state/` remains the durable local fallback and must stay reconciled with OpenCode-MEM.
- Exclude developer-provided prompt workflow guides from the public repository. In particular, `/data/data/com.termux/files/home/PrismSculpt_Prompt.md` stays outside the repository and is never committed or pushed. Generated repository documentation (README, docs, PLAN, AGENTS, KICKOFF_PROMPT, `.agent-state/*`) may be committed as required.

## Adapter boundary (mandatory)

- `src/adapter/bedrockApi.ts` is the **only** authored TypeScript module allowed to import `@minecraft/server` or `@minecraft/server-ui`.
- Route every engine-facing operation through typed adapter wrappers/factories: world/dimension/block lookup and writes, verified `BlockTypes.getAll()`/`BlockTypes.get()` enumeration and safe metadata/capability probing (normalized to plain descriptors/errors), `BlockPermutation.resolve()` and permutation states, `world.structureManager` operations, `system.runJob()`/scheduling, raycasts, particles, player/event/permission access, entities, and `ActionFormData`/`ModalFormData` creation.
- Pure modules (`src/blocks`, `src/core`, `src/color`, `src/geometry`, and other pure helpers) must have zero Minecraft imports and must be testable with plain Node. `src/blocks/*` consumes injected normalized descriptors/providers from the adapter; it never imports `@minecraft/server` or `@minecraft/server-ui` directly.
- Python must never embed authored game logic as JavaScript source strings. Python may emit deterministic data/config outputs such as manifests, the verified `palette_db.js` (Phase 3, never a fixed runtime block list), and build metadata.
- The adapter is the intended narrow compatibility boundary for future API migrations; do not leak raw engine objects throughout domain code.

## Runtime block registry and colour-data separation

- The runtime block registry is the shared source of available block types for the selector, searchable catalogue, category filters, favourites/custom palettes, gradient/recommender/remapping/dithering features, Shape Lock, material replacement, brushes, and blueprint/selection workflows. Each consumer must check the relevant verified capability and verification status before use; unsupported operations fail safely with an actionable reason.
- Track orthogonal typed states that may coexist: `discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, and `unavailable`. Do not collapse them into one enum or imply that `registered` means colour-verified.
- Conservative classification only: use verified stable metadata/capabilities or trusted bundled metadata. Potential categories include full solid, partial, stairs/slabs, walls/fences, decorative, transparent, plants/vegetation, gravity-affected, interactive, liquid-related, and explicit unknown/unclassified. Never infer full-cube, non-interactive, unaffected-by-gravity, safe-to-replace, or Shape-Lock compatibility from an identifier or display name.
- Colour-critical calculations and recommendations (Oklab gradients, HSV/brightness/contrast remapping, dithering, similarity ranking, AO colour shading, colour-based replacement) accept only registered, `color_verified` candidates with required capability flags and exclude `color_unverified` blocks by default. Any fallback must be off by default, explicitly selected by the user, clearly labelled as unverified/non-colour-measurement behaviour, and must never fabricate measurements. Neutral placeholder display colours are UI chrome only and never enter colour math.
- Registry requirements: canonical IDs, duplicate prevention, deterministic ordering, lookup/filter/search/category APIs, metadata revalidation, graceful missing/renamed/unavailable handling, recovery from missing/invalid cached state, immutable reads of the colour database, and optional persistence only through supported stable APIs. Discovery must be incremental, cached, error-safe, and non-blocking on mobile; do not repeat expensive full scans during normal gameplay or block world loading.
- Offline-first colour-data extension: a versioned, independently validated colour-data format (schema/version, provenance/licensing, measurement method) may be architected for future extension, but no remote delivery, companion service, account requirement, or unsupported networking API may be introduced or claimed.

## Coding guardrails and forbidden patterns

- Strict TypeScript. No `any` to silence errors, blanket `@ts-ignore`, fake ambient declarations, or unchecked casts without documented proof.
- Use explicit data contracts, small cohesive functions, structured errors (no swallowed failures), and defensive validation at user-input, world-boundary, and permutation boundaries.
- Any `skipLibCheck` addition must be documented with why it is needed for third-party declarations and must not hide an error in authored source.
- Keep pure math (Oklab/HSV, geometry, slicing, transforms, scoring, dithering, undo pointer logic) independent of Minecraft imports and unit-tested.
- Comments explain non-obvious Bedrock behavior, math, or safety decisions only.
- Forbidden:
  - beta/preview/rc Script API imports or experimental toggles in the add-on;
  - `@minecraft/debug-utilities` in the main build;
  - direct Bedrock API calls outside `src/adapter/bedrockApi.ts`;
  - raw unchecked JavaScript source strings inside Python;
  - unbounded synchronous bulk-edit loops that monopolize a tick;
  - mutations that bypass permission checks, chunk checks, transaction capture, or undo;
  - silent fallback from unknown/unloaded blocks to air;
  - TODO/FIXME/placeholder functions or menu entries for advertised features;
  - random UUID generation at build time or timestamps/random values embedded in generated artifacts;
  - fabricated palette data used to reach a target entry count;
  - fabricating RGB/HSV/Oklab/roughness/variance/light-emission/other measurements or unsupported block properties for discovered blocks; treating placeholder UI swatches as measured colour; admitting `color_unverified` blocks into colour-critical calculations/recommendations without an explicit documented user-selected non-fabricating fallback;
  - inferring cube/gravity/interactivity/safe-replace/Shape-Lock compatibility from identifiers or display names; hiding unknown classifications;
  - mutating the immutable compiled palette database at runtime, baking a fixed runtime block list as the source of available blocks, or relying on beta/experimental/undocumented/internal block-discovery APIs;
  - duplicate runtime registrations, blocking world load with discovery, or repeated expensive full scans during normal gameplay;
  - runtime network requests or external services;
  - secrets/API keys/tokens in Git, source, logs, memory, manifests, archives, or docs;
  - `.git`, `node_modules`, `src`, tests, Python tooling, docs, state files, logs, or unrelated files inside the `.mcaddon`;
  - force-pushing, destructive cleanup (`git reset --hard`, `git clean -fd`), or overwriting unrelated user work;
  - claiming a feature, test, CI run, playtest, or performance result is complete without observed evidence.

## Build and determinism rules

- `python3 build_pack.py` is the single canonical build/package entry point. It must type-check, bundle `src/main.ts` with local esbuild, validate manifests/scripts/assets, stage only importable pack content, write a deterministic archive, reopen and validate it, and print a summary including SHA-256. It exits non-zero on any failed check.
- Manifest UUIDs come from committed `config/pack-config.json`; never generate UUIDs or timestamps during a build.
- Deterministic zip entries: sorted names, fixed metadata (1980-01-01 00:00:00, mode 0644). Repeated builds of identical inputs must produce identical bytes/SHA-256.
- Archive allowlist for `PrismSculpt.mcaddon`: exactly `PrismSculpt_BP/manifest.json`, `PrismSculpt_BP/pack_icon.png`, `PrismSculpt_BP/scripts/main.js`, `PrismSculpt_RP/manifest.json`, `PrismSculpt_RP/pack_icon.png`.
- Preview is the default build mode and is the only valid mode through Phase 2. Release mode must fail clearly until Phase 3 palette/release requirements are configured; never label a preview artifact as release.

## Verification gates (exact, from repository root)

Required local gates:

```sh
npm run typecheck          # tsc --noEmit
npm run build:test         # tsc -p tsconfig.test.json -> build/test
node --test                # real Node test run
python3 -m pytest          # real Python test run
python3 build_pack.py      # canonical build; defaults to --mode preview
git diff --check
```

Clean-install / full phase gate when files exist:

```sh
npm ci
python3 -m pip install -r requirements-dev.txt
npm run typecheck
npm run build:test
node --test
python3 -m pytest
python3 build_pack.py --mode preview
git diff --check
```

Phase gate also verifies the produced `dist/PrismSculpt.mcaddon` archive contents, and that two consecutive builds produce the same SHA-256. CI is `.github/workflows/bedrock-ci.yml` running on GitHub Actions with BDS pinned to `1.26.71.1`; the public remote is configured (`AgentNex/Prism-Sculpt`, D-012) and, once the workflow exists (Phase 1 Task 4), actual CI status must be inspected with `gh run list`/`gh run watch`. If the workflow does not exist yet or no run has completed, record that accurate status and never claim CI passed.

Rules for gates:

- Do not replace any required gate with `echo` or a no-op success.
- If a gate is not applicable yet, create the smallest real harness needed so it executes genuinely.
- On failure: capture the real error, fix the root cause (not the assertion/log filter), add/adjust a regression test, rerun the failed gate and the full required phase gate.
- Record actual commands, timestamps, and concise results in `.agent-state/TEST_RESULTS.md`. Never fabricate results.

## Phase-gate and continuation rule

- **Phase 2 (Wave 2) is COMPLETE and reported; Phase 3 (Wave 3) is NOT AUTHORIZED.** Do not implement Phase 3+ features (palette compiler/verified colour database, Oklab/HSV/colour math, gradients/dithering/similarity/AO, registry-backed catalogue/colour UI, builder tools, brushes, clipboard, complete touch UI, particle visualizers) or leave TODO placeholders for advertised features. Phase 2 already implements the adapter discovery probes, pure `src/blocks/*` registry foundation, chunk slicer/job queue, bounds/selection, safety guards, transaction engine/memory-structure undo-redo, raycast selection, minimal stick-triggered touch UI, and preview build.
- Phase dependencies: Phases 1-2 are complete; Phase 3 implements the verified palette compiler + registry-backed catalogue/colour features with `color_unverified` exclusion; Phase 4 wires all selectors/catalogues/tools through the shared registry with capability checks; Phase 5 gathers discovery/registry performance, offline/recovery, large-registry, and non-regression evidence; Phase 6 verifies the final acceptance scenario and docs.
- One explicit developer `CONTINUE` authorizes exactly one next wave/phase; it never authorizes all remaining phases. Feedback, questions, "looks good", `STATUS`, `REVIEW`, or `what next?` are not approval to advance. `APPLY FEEDBACK: ...` patches only the already authorized scope, validates, updates state, and stops unless `CONTINUE` is also explicit. `PAUSE` makes work safe, saves state, and stops.
- Never skip a failed gate, unresolved blocker, or developer-required review to advance.
- At phase end: run the full verification gate, update `.agent-state/*` and OpenCode-MEM (namespace `opencode-mem`; read it at session start, use `.agent-state/` as fallback if unavailable, never invent tool schemas), commit on the phase branch, push the phase branch and updated `main` to `origin` (`AgentNex/Prism-Sculpt`) without committing developer-provided prompt guides, verify the push and any triggered GitHub Actions run, deliver the phase report in the format of `PrismSculpt_Prompt.md` section 6.5, and STOP. Do not append next-phase work after the report.
- The four manual Android playtest checkpoints are milestone-only. Never mark a checkpoint PASSED without the developer's explicit report; otherwise keep it `NOT REACHED`/`PENDING` (or `WAIVED` only when the developer explicitly waives it). The amended checkpoint cards include runtime-discovery/world-load checks and registry-backed catalogue/`color_unverified` checks as documented in `docs/TESTING.md` and `.agent-state/PLAYTESTS.md`.
