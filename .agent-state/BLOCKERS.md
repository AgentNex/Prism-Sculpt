# Blockers

Real blockers for PrismSculpt (`prismsculpt:` namespace) only. Record owner/action needed and do not claim blocked work as passed.

## B-001 - No Git remote configured (external blocker) - RESOLVED 2026-12-27

- **Status:** RESOLVED (remote created and configured with explicit developer approval; D-012)
- **Observed:** 2026-12-27 in `/data/data/com.termux/files/home/PrismSculpt` on branch `phase-1` (`git remote -v` was empty; new repository, base commit `9a7d63a`).
- **Resolution:** On explicit developer instruction, the public GitHub repository `https://github.com/AgentNex/Prism-Sculpt` was created and configured as `origin` (`https://github.com/AgentNex/Prism-Sculpt.git`). Generated/changed code and docs are pushed to this same repo after every authorized phase; the developer-provided master prompt/workflow guide is excluded.
- **CI status:** RESOLVED/PASSED. `.github/workflows/bedrock-ci.yml` exists and observed GitHub Actions `Bedrock CI` runs passed on Phase 1 commit `500a0a6` on `phase-1` ([run 52061685860](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685860)) and `main` ([run 52061685152](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52061685152)), and on Phase 2 code-complete commit `d573df0` on `phase-2` ([run 52141860593](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141860593)) and `main` ([run 52141866493](https://github.com/AgentNex/Prism-Sculpt/actions/runs/52141866493)), including headless BDS `1.26.71.1` smoke with the `PrismSculpt BP` pack loaded and the Phase 2 marker/discovery summary observed in `bds.log`. Earlier failed Phase 2 BDS runs `52141461577`/`52141467002` exposed the log-parser zero-count false positive fixed in `d573df0`. Full details are recorded in `TEST_RESULTS.md`.

## Open blockers

- **None.** Phases 1-3 are implemented; `phase-3` and `main` carry the Phase 3 work (observed CI/BDS evidence recorded in `TEST_RESULTS.md` when available).
- **Not a blocker:** Phase 4 (Wave 4) is not authorized yet and awaits an explicit developer `CONTINUE`.
- **Not a blocker:** Android manual playtest Checkpoints 1 (Phase 2) and 2 (Phase 3) are **PENDING** awaiting the developer's explicit reports; Checkpoints 3-4 are NOT REACHED / PENDING.

## Notes (not blockers)

- **OpenCode-MEM:** exposed under tool namespace `opencode-mem` (available methods include `mem_context`, `mem_search`, `mem_save`, `mem_update`, `mem_list_projects`, `mem_stats`, `mem_session_start`, `mem_session_summary`, `mem_session_end`). PrismSculpt memory is maintained under project `prismsculpt` and includes ID 66 (architecture amendment), ID 67 (handoff updated through Phase 2), ID 68 (pinned repo/push/CI policy), ID 69 (Phase 1 CI/BDS verification and fixes), plus Phase 2 completion/handoff/CI records maintained at the Phase 2 boundary. `.agent-state/` remains the durable local fallback; reconcile at session start and phase boundaries, and update via MCP at milestones and when repo/CI facts change. Do not store secrets.
- **Non-blocking review notes:** Phase 2 fresh review deferred Minors: (1) outer generator exception escaping `submitGeneratorJob` not caught/logged; (2) discovery cap 4096 leaves session active for >262k descriptors; (3) UI volume pre-check doesn't enforce engine's 64-per-axis snapshot cap (100x5x1 passes UI, fails at engine start); (4) completed/cancelled/failed job queue metadata retained for session; (5) `showActionMenu` bounds selection against original buttons length if non-string buttons were skipped (unreachable via internal specs). Phase 1 optional hardening notes remain (inspect ContentLog files, unreachable branch cleanup, mount zip-corruption wrapping, CLI `main()` wiring test, redirect/signal hardening, GitHub Actions Node 20 deprecation warnings).
- No other external blockers are currently known. `--mode release` failing in Phase 3 is intentional behavior, not a blocker.
