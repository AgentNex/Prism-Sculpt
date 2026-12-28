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
- **Artifact:** `dist/PrismSculpt.mcaddon` preview, **71530 bytes**, SHA-256 `b53ae17afe1148fb168db6c13eea96b62e88bc2b4b787f7b14ae4bd537253c9f`, identical across two local builds; BP mcpack `82ee04dfd82b066ecc02a00be976b835abe6fa64ad8c9ce61629054625c1cf33`, RP mcpack `c8af4c5c5ca74c27044159a31acb1ab973953665c28be9111b1a5c8e56ce9a10`
- **Local gate (2026-12-28):** `npm run typecheck` PASS; Node tests **181 pass / 0 fail**; pytest **131 passed**; deterministic preview build twice; palette report/database validation PASS; `git diff --check` clean
- **CI / BDS:** Phase 3 runs **NOT YET OBSERVED** at this writing; no Phase 3 CI pass is claimed. Phase 2 observed passing runs remain `52141860593` (`phase-2`) and `52141866493` (`main`) on `d573df0`.
- **Playtests:** Checkpoint 1 (Phase 2) and Checkpoint 2 (Phase 3) are **PENDING**; Checkpoints 3-4 not reached. Never mark passed without the developer's explicit report.
- **Locked stack:** TypeScript + esbuild, Python 3 stdlib build, Node.js `>=24`, `@minecraft/server@2.0.0`, `@minecraft/server-ui@2.0.0`, `min_engine_version [1, 21, 90]`, BDS `1.26.71.1`, preview default
- **Memory:** reconcile `opencode-mem` project `prismsculpt` at phase end with these facts
- **Rule:** one explicit `CONTINUE` authorizes exactly one wave. Stop after the Phase 3 report.
