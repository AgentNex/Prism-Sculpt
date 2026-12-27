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
- No production palette values may be invented. Phase 1 has no palette data; palette compilation is deferred to Phase 3.
- No runtime network calls, external services, or distributed generation. `tools/ci/*` may contact only official Minecraft/BDS endpoints during CI, never the shipped add-on.
- No Git remote is configured. Never create or configure a remote, change repository visibility, or push without explicit developer approval.

## Adapter boundary (mandatory)

- `src/adapter/bedrockApi.ts` is the **only** authored TypeScript module allowed to import `@minecraft/server` or `@minecraft/server-ui`.
- Route every engine-facing operation through typed adapter wrappers/factories: world/dimension/block lookup and writes, `BlockPermutation.resolve()` and permutation states, `world.structureManager` operations, `system.runJob()`/scheduling, raycasts, particles, player/event/permission access, entities, and `ActionFormData`/`ModalFormData` creation.
- Pure modules (`src/core`, `src/color`, `src/geometry`, and other pure helpers) must have zero Minecraft imports and must be testable with plain Node.
- Python must never embed authored game logic as JavaScript source strings. Python may emit deterministic data/config outputs such as manifests, `palette_db.js` (Phase 3), and build metadata.
- The adapter is the intended narrow compatibility boundary for future API migrations; do not leak raw engine objects throughout domain code.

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
- Preview is the default build mode and is the only valid Phase 1 mode. Release mode must fail clearly in Phase 1 until palette/release requirements are configured; never label a Phase 1 artifact as release.

## Verification gates (exact, from repository root)

Phase 1 required local gates:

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

Phase gate also verifies the produced `dist/PrismSculpt.mcaddon` archive contents, and that two consecutive builds produce the same SHA-256. CI is `.github/workflows/bedrock-ci.yml` running on GitHub Actions with BDS pinned to `1.26.71.1`; actual CI status must be inspected with `gh run list`/`gh run watch` when a remote exists. If no remote exists, record the blocker and never claim CI passed.

Rules for gates:

- Do not replace any required gate with `echo` or a no-op success.
- If a gate is not applicable yet, create the smallest real harness needed so it executes genuinely.
- On failure: capture the real error, fix the root cause (not the assertion/log filter), add/adjust a regression test, rerun the failed gate and the full required phase gate.
- Record actual commands, timestamps, and concise results in `.agent-state/TEST_RESULTS.md`. Never fabricate results.

## Phase-gate and continuation rule

- The current authorized run executes **Phase 1 (Wave 1) only**. Do not implement Phase 2+ features (job queue, undo, raycast, tools, palette, forms workflow, brushes, clipboard) or leave TODO placeholders for advertised features.
- One explicit developer `CONTINUE` authorizes exactly one next wave/phase; it never authorizes all remaining phases. Feedback, questions, "looks good", `STATUS`, `REVIEW`, or `what next?` are not approval to advance. `APPLY FEEDBACK: ...` patches only the already authorized scope, validates, updates state, and stops unless `CONTINUE` is also explicit. `PAUSE` makes work safe, saves state, and stops.
- Never skip a failed gate, unresolved blocker, or developer-required review to advance.
- At phase end: run the full verification gate, update `.agent-state/*` and OpenCode-MEM (namespace `opencode-mem`; read it at session start, use `.agent-state/` as fallback if unavailable, never invent tool schemas), commit on the phase branch, deliver the phase report in the format of `PrismSculpt_Prompt.md` section 6.5, and STOP. Do not append next-phase work after the report.
- The four manual Android playtest checkpoints are milestone-only. Never mark a checkpoint PASSED without the developer's explicit report; otherwise keep it `NOT REACHED`/`PENDING` (or `WAIVED` only when the developer explicitly waives it).
