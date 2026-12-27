# Blockers

Real blockers for PrismSculpt (`prismsculpt:` namespace) only. Record owner/action needed and do not claim blocked work as passed.

## B-001 - No Git remote configured (external blocker)

- **Status:** OPEN
- **Observed:** 2026-12-27 in `/data/data/com.termux/files/home/PrismSculpt` on branch `phase-1` (`git remote -v` is empty; new repository, base commit `9a7d63a`).
- **Impact:** The branch cannot be pushed and the actual GitHub Actions / Bedrock Dedicated Server smoke run cannot be triggered or inspected (`gh run list` has no run to inspect). Therefore actual CI/BDS status is **NOT RUN (blocked)**, not passed.
- **Owner/action needed:** Developer approval to create/configure a Git remote (e.g. a GitHub repository) and authorize pushing the branch. Do not create a remote, change visibility, or push without explicit developer approval.
- **Still required locally (not blocked):** Phase 1 Task 4 must create `.github/workflows/bedrock-ci.yml` (pinning BDS `1.26.71.1` and the official download endpoint) and locally verify the BDS log parser and smoke-helper behavior with hermetic fixture/unit tests (`python3 -m pytest`), including YAML validity where feasible. These local verifications have not been run yet (Tasks 2-4 pending).
- **Update rule:** If a remote is later configured and approved, push, discover the real run ID with `gh run list`, inspect with `gh run watch <RUN_ID> --exit-status`, and update this file plus `TEST_RESULTS.md` with the actual run URL/ID and true status.

## Notes (not blockers)

- **OpenCode-MEM:** exposed under tool namespace `opencode-mem` (available methods include `mem_context`, `mem_search`, `mem_save`, `mem_update`, `mem_list_projects`, `mem_stats`, `mem_session_start`, `mem_session_summary`, `mem_session_end`). No PrismSculpt memory existed at preflight. `.agent-state/` remains the durable local fallback; reconcile at phase boundaries. Do not store secrets.
- No other external blockers are currently known. `--mode release` failing in Phase 1 is intentional behavior, not a blocker.
