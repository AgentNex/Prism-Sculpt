# Test Results

Record only commands actually executed and outputs actually observed. Never fabricate results.

**No automated build/test gates have run yet.** As of the Task 1 documentation commit, the 2026-12-27 architecture amendment docs sync, and the public-repository/CI-policy setup, the TypeScript project, Python build pipeline, and test harnesses do not exist yet (they are created by Phase 1 Tasks 2-4). No `npm run typecheck`, `node --test`, `python3 -m pytest`, `python3 build_pack.py`, CI/BDS run, or playtest has been executed. No `dist/PrismSculpt.mcaddon` artifact exists yet. The amendment and repository setup were architecture/documentation/policy steps only; their checks below are documentation/remote-setup checks, not code/build/CI/playtest results.

## Automated test / gate log

| Date (UTC) | Phase/Task | Command | Result | Evidence / Notes |
| --- | --- | --- | --- | --- |
| _pending_ | _Task 2_ | _`npm run typecheck`_ | _NOT RUN_ | _first run after Task 2_ |
| _pending_ | _Task 2_ | _`npm run build:test` + `node --test`_ | _NOT RUN_ | _first real Node unit test_ |
| _pending_ | _Task 3_ | _`python3 -m pytest`_ | _NOT RUN_ | _pack builder/integrity tests_ |
| _pending_ | _Task 3_ | _`python3 build_pack.py --mode preview`_ | _NOT RUN_ | _preview build, archive validation, SHA-256_ |
| _pending_ | _Task 4_ | _BDS log parser/smoke fixture tests_ | _NOT RUN_ | _local fixtures; no BDS launch on Termux_ |
| _pending_ | _CI_ | _GitHub Actions / BDS smoke_ | _NOT RUN - WORKFLOW NOT CREATED_ | _public remote `AgentNex/Prism-Sculpt` configured 2026-12-27 (B-001 resolved); `.github/workflows/bedrock-ci.yml` is created in Task 4; no workflow/run exists yet_ |
| _pending_ | _Playtests_ | _Android Checkpoints 1-4_ | _NOT REACHED / PENDING_ | _see `PLAYTESTS.md`_ |

## Documentation checks (Task 1)

| Date (UTC) | Check | Result | Notes |
| --- | --- | --- | --- |
| 2026-12-27 | All 15 Task 1 files exist and are non-empty | PASS | Python existence/size check over the 15 required files: 0 missing, 0 empty |
| 2026-12-27 | Cross-document consistency (product name, namespace `prismsculpt:`, `PrismSculpt_BP`/`PrismSculpt_RP`, `PrismSculpt.mcaddon`, API `2.0.0`, `min_engine_version [1, 21, 90]`, commands, Phase 1-only status, required source URLs/declarations, four playtest statuses) | PASS | Custom Python doc-consistency check returned 0 errors; documentation check only, not a build/code test |
| 2026-12-27 | `git diff --check` | PASS | Clean on staged Task 1 files (no whitespace errors/conflict markers) |
| 2026-12-27 | `.gitignore` keeps durable files tracked and ignores build/dependency/scratch paths | PASS | `git check-ignore` confirmed `.agent-state/`, `docs/`, `config/` not ignored; `node_modules/`, `dist/`, `.superpowers/` ignored |

## Architecture amendment documentation checks (2026-12-27, docs only)

| Date (UTC) | Check | Result | Notes |
| --- | --- | --- | --- |
| 2026-12-27 | Master prompt + repo docs contain amendment terms (runtime registry vs verified colour DB, `BlockTypes.getAll()`/`get()`/`BlockType.id`, orthogonal states, conservative classification, colour gating, offline/no-remote-claim, updated phases/checkpoints/acceptance/docs) | PASS | Python text-consistency check over prompt and 13 repo docs (0 errors after check needles aligned with wording) |
| 2026-12-27 | `docs/DATA_SCHEMAS.md` and `docs/TESTING.md` exist and are non-empty | PASS | 163 and 89 lines; architecture/design contracts only |
| 2026-12-27 | `git diff --check` | PASS | Clean on amended docs/state files; no whitespace errors or conflict markers |
| 2026-12-27 | No code/build/test/config/workflow files added or modified by amendment | PASS | `git status` shows only docs, `AGENTS.md`, `KICKOFF_PROMPT.md`, `PLAN.md`, `README.md`, `.agent-state/*`; no `src/`, `tests/`, `build_pack.py`, `package.json`, workflow |
| 2026-12-27 | OpenCode-MEM updated and readback confirmed | PASS | `mem_save` created IDs 66 (architecture/runtime-block-registry-separation) and 67 (handoff/phase-1-state) under project `prismsculpt`; `mem_context` readback returned both records |

These are documentation verification checks only. No automated build/test gate, CI/BDS run, or playtest has been executed.

## Repository setup and push checks (2026-12-27, docs/remote setup only)

| Date (UTC) | Check | Result | Notes |
| --- | --- | --- | --- |
| 2026-12-27 | Create public GitHub repo and configure `origin` | PASS | `gh repo create AgentNex/Prism-Sculpt --public --source=. --remote=origin`; `gh repo view` reported `visibility: PUBLIC`, URL `https://github.com/AgentNex/Prism-Sculpt`; `git remote -v` matched `https://github.com/AgentNex/Prism-Sculpt.git` |
| 2026-12-27 | Push generated repository files to `main` and `phase-1` | PASS | Setup commit `cdfa06c` pushed to both branches; `git ls-remote --heads origin` showed both at `cdfa06c09057a4b40c31036686e2ef17965c6d08`; `gh repo view` reported non-empty repo; default branch set/verified as `main` |
| 2026-12-27 | Developer-provided master prompt excluded from public repo | PASS | `gh api repos/AgentNex/Prism-Sculpt/contents/PrismSculpt_Prompt.md` returned not found; recursive GitHub tree contained only generated repository files (no `PrismSculpt_Prompt.md`); `.gitignore` excludes harness scratch/build/deps/logs/secrets |
| 2026-12-27 | OpenCode-MEM standing policy saved, pinned, and read back | PASS | Under project `prismsculpt`, `mem_save` created ID 68 (`repository/github-push-ci-policy`, type `policy`); `mem_pin` returned `pinned: true`; `mem_context` returned ID 68 pinned along with IDs 66 and 67 |
| 2026-12-27 | `git diff --check` on repository setup docs/state | PASS | Clean before commit (no whitespace errors/conflict markers) |
| 2026-12-27 | GitHub Actions workflow / BDS smoke run | NOT RUN — WORKFLOW NOT CREATED | `.github/workflows/bedrock-ci.yml` is Phase 1 Task 4; `gh run list --repo AgentNex/Prism-Sculpt` returned no runs; no CI success claimed |

These are remote-setup/documentation checks only. No automated build/test gate, CI/BDS run, or playtest has been executed.

## Phase 1 verification gate

Not yet reached. When Tasks 2-4 are complete, run from repository root and record each real result:

```sh
npm ci
npm run typecheck
npm run build:test
node --test
python3 -m pytest
python3 build_pack.py --mode preview
git diff --check
```

Plus: inspect `dist/PrismSculpt.mcaddon` entries, confirm two consecutive builds produce identical SHA-256, and update `dist/PrismSculpt.mcaddon` size/SHA-256 and CI status (or the precise blocker) here.
