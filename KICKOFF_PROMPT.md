# PrismSculpt Kickoff Prompt

Use this prompt at the start of any new agent session on PrismSculpt. It preserves the phase gate and continuation contract.

## First actions

1. Read `AGENTS.md`, `PLAN.md`, and `.agent-state/HANDOFF.md`. Then read `.agent-state/CURRENT_STATE.md`, `PROGRESS.md`, `DECISIONS.md`, `TEST_RESULTS.md`, `BLOCKERS.md`, and `PLAYTESTS.md` as needed.
2. Check whether OpenCode-MEM is exposed (tool namespace `opencode-mem`). If it is available, read PrismSculpt memory and reconcile it with `.agent-state/`; refresh memory at milestones and phase end using only verified facts and discovered tool schemas. If it is unavailable, use `.agent-state/` as durable fallback and record that limitation. Never store secrets.
3. Inspect repository state without destroying work: `git status`, `git branch --show-current` (expected `phase-1`), `git log --oneline -5`, and `git remote -v` (no remote is configured). Do not run destructive commands.

## Reasons and guardrails

- Follow `AGENTS.md` permanently: PrismSculpt identity/namespace `prismsculpt:`, stable-only Bedrock API pins (`@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`), `min_engine_version [1, 21, 90]`, `src/adapter/bedrockApi.ts` as the only engine-import boundary, deterministic `python3 build_pack.py` build, forbidden patterns, and exact verification gates.
- Work only the tasks listed in `PLAN.md` for the authorized wave, in order, meeting each Definition of Done before marking it complete.
- Never claim a test, CI run, playtest, artifact hash, or performance result that was not actually observed. Record actual commands/results in `.agent-state/TEST_RESULTS.md`.
- No Git remote exists. Creating/configuring a remote or pushing requires explicit developer approval. Do not claim GitHub Actions or BDS CI ran when no remote exists; record the blocker in `.agent-state/BLOCKERS.md`.

## Phase gate

- Execute only the wave authorized in `.agent-state/CURRENT_STATE.md` (currently **Phase 1 / Wave 1 only**). Phase 2 is not authorized.
- One explicit `CONTINUE` authorizes exactly one next wave: after that wave's report, stop and wait again.
- A message containing only feedback, questions, "looks good", `STATUS`, or `REVIEW` is not approval to advance. Apply requested corrections within the completed/authorized scope only when clearly asked (`APPLY FEEDBACK`), validate, update state, and stop. `PAUSE` makes work safe, saves state, and stops.
- When intent is uncertain, do not advance a phase.

## Session close

- Run the required verification gates from `AGENTS.md` that apply to the work (real runs only; no no-op gates).
- Update `.agent-state/*` and OpenCode-MEM with verified state, commit on the authorized branch, deliver the phase report using `PrismSculpt_Prompt.md` section 6.5, and **stop after the report**. Do not start the next wave inside the same run.
