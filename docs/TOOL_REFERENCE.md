# PrismSculpt Tool Reference

## Phase 1: zero player-facing tools

**Phase 1 ships zero player-facing tools, items, menus, or commands.** There are no custom `prismsculpt:` items, blocks, forms, brushes, clipboard features, or color tools in the Phase 1 preview add-on.

What the Phase 1 preview actually does at world start:

- `src/main.ts` imports `initializeRuntime` from `src/adapter/bedrockApi.ts` and calls it once.
- The adapter schedules one log line through `system.run`: `[PrismSculpt] PrismSculpt: initialized phase=1 preview` (from `BOOT_MARKER = "PrismSculpt: initialized phase=1 preview"`).
- This is idempotent (runs once) and is the only runtime behavior. No block discovery/registry, world edits, events, network calls, particles, forms shown to players, or player interactions are registered.

Phase 1 constraints:

- Minecraft Bedrock stable Script API only: `@minecraft/server@2.0.0` and `@minecraft/server-ui@2.0.0`.
- `min_engine_version [1, 21, 90]`; no experimental toggles required or supported.
- Preview only (`--mode preview`); not a release.

Future-phase tools, brushes, color features, runtime block discovery/registry-backed selector/catalogue, and UI are intentionally **not documented here** because they are not implemented yet. Architecture-only contracts for the runtime block registry and colour separation are in `docs/ARCHITECTURE.md`, `docs/DATA_SCHEMAS.md`, and `docs/TESTING.md`; this reference will list features only when they actually ship in authorized later waves. `prismsculpt:` is reserved as the namespace prefix for future namespaced identifiers.
