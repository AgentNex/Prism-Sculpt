# Blockers

Real blockers for PrismSculpt (`prismsculpt:` namespace) only. Record owner/action needed and do not claim blocked work as passed.

## B-001 - No Git remote configured (external blocker) - RESOLVED 2026-12-27

- **Status:** RESOLVED (remote created and configured with explicit developer approval; D-012)
- **Observed:** 2026-12-27 in `/data/data/com.termux/files/home/PrismSculpt` on branch `phase-1` (`git remote -v` was empty; new repository, base commit `9a7d63a`).
- **Resolution:** On explicit developer instruction, the public GitHub repository `https://github.com/AgentNex/Prism-Sculpt` was created and configured as `origin` (`https://github.com/AgentNex/Prism-Sculpt.git`). Generated/changed code and docs are pushed to this same repo after every authorized phase; the developer-provided master prompt/workflow guide is excluded.
- **Remaining CI status:** Actual CI/BDS status is **NOT RUN**, not passed. Phase 1 Task 4 must create `.github/workflows/bedrock-ci.yml` (pinning BDS `1.26.71.1` and the official download endpoint) and locally verify the BDS log parser and smoke-helper behavior with hermetic fixture/unit tests (`python3 -m pytest`). After the workflow exists, push, discover the real run ID with `gh run list`, inspect with `gh run watch <RUN_ID> --exit-status`, and record the actual run URL/ID and true status in `TEST_RESULTS.md`. The developer's standing instruction requires GitHub Actions CI/CD whenever needed.
- **Open item (not a remote blocker):** Phase 1 Tasks 2-4 and local verification gates are still pending; no workflow or CI run exists yet.

## Notes (not blockers)

- **OpenCode-MEM:** exposed under tool namespace `opencode-mem` (available methods include `mem_context`, `mem_search`, `mem_save`, `mem_update`, `mem_list_projects`, `mem_stats`, `mem_session_start`, `mem_session_summary`, `mem_session_end`). PrismSculpt memory is maintained under project `prismsculpt` and includes the architecture amendment, Phase 1 handoff, and public-repo/push/CI policy (D-012). `.agent-state/` remains the durable local fallback; reconcile at session start and phase boundaries, and update via MCP at milestones and when repo/CI facts change. Do not store secrets.
- No other external blockers are currently known. `--mode release` failing in Phase 1 is intentional behavior, not a blocker.
