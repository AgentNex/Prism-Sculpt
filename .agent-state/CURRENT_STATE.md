# Current State

- **Product:** PrismSculpt (`prismsculpt:` namespace)
- **Repository root:** `/data/data/com.termux/files/home/PrismSculpt`
- **Remote:** `origin` -> `https://github.com/AgentNex/Prism-Sculpt.git`; public repository `https://github.com/AgentNex/Prism-Sculpt`, default branch `main`
- **Branch:** `phase-3` (Phase 3 commits; `main` is fast-forwarded at phase completion)
- **Phase:** Phase 3 (Wave 3) - implemented and locally verified; **Checkpoint 2 PENDING**; Phase 4 not started
- **Authorized wave:** Wave 3 only (Phase 3), per the developer's `CONTINUE`
- **Last completed task:** Phase 3 Tasks 14-20 (palette, colour intelligence, catalogue/colour UI, engine `blockMap`, adapter forms/states/sampling, build/palette embedding, docs/reports)
- **Boot marker:** `PrismSculpt: initialized phase=3 preview`
- **Verified palette:** 221 entries, target 500, shortfall 279; source `MCBlockColors` MIT commit `e8b3f57cdd012ada1344d20efce4c157602ecb83`; entries SHA-256 `c7f6ff8c67e53f667476c4bf5f523638ffaf03e76c8b9e195f08596aafa81b71`; file SHA-256 `8755595529a9d64571e102b36f30d0a64e5fb4b950a1dd6a09cdb1aa6850f476`
- **Artifact:** `dist/PrismSculpt.mcaddon` preview, **72086 bytes**, SHA-256 `6ee02a601252247c6aec2c822f2673bd207945940db1e66973ed894dfa92434f`, identical across two local builds; BP mcpack `98400a2be510a1079901cb3a6f6e151995c0721506a04e8b1932172eb4badf08`, RP mcpack `c8af4c5c5ca74c27044159a31acb1ab973953665c28be9111b1a5c8e56ce9a10`
- **Local gate (2026-12-28):** `npm run typecheck` PASS; Node tests **186 pass / 0 fail**; pytest **132 passed**; deterministic preview build twice; palette report/database validation PASS; `git diff --check` clean
- **CI / BDS:** PASSED on observed Phase 3 run [52210782696](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52210782696) (`phase-3`, commit `c6033e7`, 42s): artifact SHA-256 matched the then-build `b53ae17a…253c9f` (71530 bytes); post-review CI passed on `phase-3` run [52212254966](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212254966) and `main` run [52212260426](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52212260426) with the current `6ee02a60…434f` (72086 bytes) artifact; `bds.log` shows BDS `1.26.71.1`, `PrismSculpt: initialized phase=3 preview`, discovery `1507/1507 ... errors 0`, registry `1507 total, 1507 available, 221 colour verified, 1286 color_unverified`. A final docs/state commit may have a later run recorded in `TEST_RESULTS.md`. Phase 2 observed passing runs remain `52141860593`/`52141866493` and `52142515637`/`52142520974`.
- **Playtests:** Checkpoint 1 (Phase 2) and Checkpoint 2 (Phase 3) are **PENDING**; Checkpoints 3-4 not reached. Never mark passed without the developer's explicit report.
- **Locked stack:** TypeScript + esbuild, Python 3 stdlib build, Node.js `>=24`, `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, `min_engine_version [1, 21, 90]`, BDS `1.26.71.1`, preview default
- **Memory:** reconcile `opencode-mem` project `prismsculpt` at phase end with these facts
- **Rule:** one explicit `CONTINUE` authorizes exactly one wave. Stop after the Phase 3 report.
