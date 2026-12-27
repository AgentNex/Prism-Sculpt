# Blockers

Real blockers for PrismSculpt (`prismsculpt:` namespace) only. Record owner/action needed and do not claim blocked work as passed.

## B-001 - No Git remote configured (external blocker) - RESOLVED 2026-12-27

- **Status:** RESOLVED (remote created and configured with explicit developer approval; D-012)
- **Observed:** 2026-12-27 in `/data/data/com.termux/files/home/PrismSculpt` on branch `phase-1` (`git remote -v` was empty; new repository, base commit `9a7d63a`).
- **Resolution:** On explicit developer instruction, the public GitHub repository `https://github.com/AgentNex/Prism-Sculpt` was created and configured as `origin` (`https://github.com/AgentNex/Prism-Sculpt.git`). Generated/changed code and docs are pushed to this same repo after every authorized phase; the developer-provided master prompt/workflow guide is excluded.
- **CI status:** RESOLVED/PASSED. `.github/workflows/bedrock-ci.yml` exists and the observed GitHub Actions `Bedrock CI` runs on commit `500a0a6` passed on `phase-1` ([run 52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860)) and `main` ([run 52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152)), including headless BDS `1.26.71.1` smoke with the `PrismSculpt BP` pack loaded and the `PrismSculpt: initialized phase=1 preview` script marker observed in `bds.log`. Earlier failed runs and their fixes are recorded in `TEST_RESULTS.md`.

## Open blockers

- **None.** Phase 1 Tasks 1-4 and the Wave 1 verification gate are complete; `phase-1` and `main` were pushed.
- **Not a blocker:** Phase 2 (Wave 2) is not authorized yet and awaits an explicit developer `CONTINUE`.
- **Not a blocker:** Android manual playtests (Checkpoints 1-4) are NOT REACHED / PENDING by design; no playtest has been requested yet.

## Notes (not blockers)

- **OpenCode-MEM:** exposed under tool namespace `opencode-mem` (available methods include `mem_context`, `mem_search`, `mem_save`, `mem_update`, `mem_list_projects`, `mem_stats`, `mem_session_start`, `mem_session_summary`, `mem_session_end`). PrismSculpt memory is maintained under project `prismsculpt` and includes ID 66 (architecture amendment), ID 67 (Phase 1 complete handoff), ID 68 (pinned repo/push/CI policy), and ID 69 (Phase 1 CI/BDS verification and fixes). `.agent-state/` remains the durable local fallback; reconcile at session start and phase boundaries, and update via MCP at milestones and when repo/CI facts change. Do not store secrets.
- **Non-blocking review notes:** optional future hardening only (inspect ContentLog files in addition to `bds.log`, unreachable exception branch cleanup, wrap `mount_addon` corruption errors, CLI `main()` wiring test, redirect/signal hardening, GitHub Actions Node 20 deprecation warnings). None blocks Phase 1.
- No other external blockers are currently known. `--mode release` failing in Phase 1 is intentional behavior, not a blocker.
