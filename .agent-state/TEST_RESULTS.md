# Test Results

Record only commands actually executed and outputs actually observed. Never fabricate results.

**No automated build/test gates have run yet.** As of the Task 1 documentation commit, the TypeScript project, Python build pipeline, and test harnesses do not exist yet (they are created by Phase 1 Tasks 2-4). No `npm run typecheck`, `node --test`, `python3 -m pytest`, `python3 build_pack.py`, CI/BDS run, or playtest has been executed. No `dist/PrismSculpt.mcaddon` artifact exists yet.

## Automated test / gate log

| Date (UTC) | Phase/Task | Command | Result | Evidence / Notes |
| --- | --- | --- | --- | --- |
| _pending_ | _Task 2_ | _`npm run typecheck`_ | _NOT RUN_ | _first run after Task 2_ |
| _pending_ | _Task 2_ | _`npm run build:test` + `node --test`_ | _NOT RUN_ | _first real Node unit test_ |
| _pending_ | _Task 3_ | _`python3 -m pytest`_ | _NOT RUN_ | _pack builder/integrity tests_ |
| _pending_ | _Task 3_ | _`python3 build_pack.py --mode preview`_ | _NOT RUN_ | _preview build, archive validation, SHA-256_ |
| _pending_ | _Task 4_ | _BDS log parser/smoke fixture tests_ | _NOT RUN_ | _local fixtures; no BDS launch on Termux_ |
| _pending_ | _CI_ | _GitHub Actions / BDS smoke_ | _NOT RUN - BLOCKED_ | _no Git remote configured; see `BLOCKERS.md` B-001_ |
| _pending_ | _Playtests_ | _Android Checkpoints 1-4_ | _NOT REACHED / PENDING_ | _see `PLAYTESTS.md`_ |

## Documentation checks (Task 1)

| Date (UTC) | Check | Result | Notes |
| --- | --- | --- | --- |
| 2026-12-27 | All 15 Task 1 files exist and are non-empty | PASS | Python existence/size check over the 15 required files: 0 missing, 0 empty |
| 2026-12-27 | Cross-document consistency (product name, namespace `prismsculpt:`, `PrismSculpt_BP`/`PrismSculpt_RP`, `PrismSculpt.mcaddon`, API `2.0.0`, `min_engine_version [1, 21, 90]`, commands, Phase 1-only status, required source URLs/declarations, four playtest statuses) | PASS | Custom Python doc-consistency check returned 0 errors; documentation check only, not a build/code test |
| 2026-12-27 | `git diff --check` | PASS | Clean on staged Task 1 files (no whitespace errors/conflict markers) |
| 2026-12-27 | `.gitignore` keeps durable files tracked and ignores build/dependency/scratch paths | PASS | `git check-ignore` confirmed `.agent-state/`, `docs/`, `config/` not ignored; `node_modules/`, `dist/`, `.superpowers/` ignored |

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
