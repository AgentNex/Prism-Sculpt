# PrismSculpt Kickoff Prompt

Use this prompt at the start of any new agent session on PrismSculpt. It preserves the phase gate and continuation contract.

## First actions

1. Read `AGENTS.md`, `PLAN.md`, and `.agent-state/HANDOFF.md`. Then read `.agent-state/CURRENT_STATE.md`, `PROGRESS.md`, `DECISIONS.md`, `TEST_RESULTS.md`, `BLOCKERS.md`, and `PLAYTESTS.md` as needed. For architecture work, also read `docs/ARCHITECTURE.md`, `docs/API_COMPATIBILITY.md`, `docs/DATA_SCHEMAS.md`, and `docs/TESTING.md`.
2. Check whether OpenCode-MEM is exposed (tool namespace `opencode-mem`). If it is available, read PrismSculpt memory and reconcile it with `.agent-state/`; refresh memory at milestones and phase end using only verified facts and discovered tool schemas. If it is unavailable, use `.agent-state/` as durable fallback and record that limitation. Never store secrets.
3. Inspect repository state without destroying work: `git status`, `git branch --show-current` (expected `phase-2` at Phase 2 completion; `main` carries the same commit), `git log --oneline -5`, and `git remote -v` (expected `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git`, public repo `https://github.com/AgentNex/Prism-Sculpt`). Do not run destructive commands.

## Reasons and guardrails

- Follow `AGENTS.md` permanently: PrismSculpt identity/namespace `prismsculpt:`, stable-only Bedrock API pins (`@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`), `min_engine_version [1, 21, 90]`, `src/adapter/bedrockApi.ts` as the only engine-import boundary, deterministic `python3 build_pack.py` build, forbidden patterns, and exact verification gates.
- Honor the 2026-12-27 architecture amendment: the runtime self-expanding block registry (discovery via verified stable `BlockTypes.getAll()`/`BlockTypes.get()` + safe verified metadata probes, injected into pure `src/blocks/*`) is separate from the immutable compiled verified colour database (`palette_db.js`). Track orthogonal states (`discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`), never fabricate colour/properties or infer cube/safe-replace/Shape-Lock compatibility from IDs/names, and exclude `color_unverified` blocks from colour-critical features by default. The Phase 2 foundation (adapter discovery provider + pure `src/blocks/*` registry/discovery/classification/compatibility/library + deferred bounded discovery job) is implemented. Phase 3+ palette/colour/catalogue/complete-UI work is not authorized yet; do not implement it or claim remote colour updates or unsupported APIs. Pinned `BlockType` exposes only `id`; do not assume more than the verified declarations provide.
- Work only the tasks listed in `PLAN.md` for the authorized wave, in order, meeting each Definition of Done before marking it complete.
- Never claim a test, CI run, playtest, artifact hash, or performance result that was not actually observed. Record actual commands/results in `.agent-state/TEST_RESULTS.md`.
- Repository/CI/memory standing instruction (explicit developer approval 2026-12-27): the public GitHub repository `AgentNex/Prism-Sculpt` is the canonical remote (`origin`). Push generated/changed code and docs after every authorized phase and whenever requested, keep `main` current at phase completion, and use GitHub Actions CI/CD for compile/typecheck/test/build/BDS checks whenever needed and available. Never commit the developer-provided `PrismSculpt_Prompt.md` or other developer-provided prompt workflow guides. Do not claim GitHub Actions or BDS CI ran unless an actual run is observed via `gh run list`/`gh run watch`; if the workflow does not exist yet or no run has completed, record that true status. Update OpenCode-MEM via the `opencode-mem` MCP server at milestones, phase boundaries, and whenever repo/CI/phase facts change, using only verified facts and no secrets.

## Phase gate

- Execute only the wave authorized in `.agent-state/CURRENT_STATE.md` (currently **Phase 2 / Wave 2 complete**; Phase 3 is **not authorized** and awaits an explicit developer `CONTINUE`).
- One explicit `CONTINUE` authorizes exactly one next wave: after that wave's report, stop and wait again.
- A message containing only feedback, questions, "looks good", `STATUS`, or `REVIEW` is not approval to advance. Apply requested corrections within the completed/authorized scope only when clearly asked (`APPLY FEEDBACK`), validate, update state, and stop. `PAUSE` makes work safe, saves state, and stops.
- When intent is uncertain, do not advance a phase.

## Session close

- Run the required verification gates from `AGENTS.md` that apply to the work (real runs only; no no-op gates).
- Update `.agent-state/*` and OpenCode-MEM with verified state, commit on the authorized branch, push to `origin` (`AgentNex/Prism-Sculpt`) and verify the push/any triggered CI run, deliver the phase report using `PrismSculpt_Prompt.md` section 6.5, and **stop after the report**. Do not start the next wave inside the same run.
