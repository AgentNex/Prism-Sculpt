import test from "node:test";
import assert from "node:assert/strict";

import { TransactionEngine } from "../../build/test/core/engine.js";
import { SelectionState } from "../../build/test/core/selection.js";
import { BlockRegistry } from "../../build/test/blocks/registry.js";

const OVERWORLD = "minecraft:overworld";
const SMALL_SLICE = Object.freeze({ x: 2, y: 2, z: 2, maxBlocksPerTick: 2 });
const SINGLE_SLICE = Object.freeze({ x: 1, y: 1, z: 1, maxBlocksPerTick: 1 });

function positionKey(position) {
  return `${position.x},${position.y},${position.z}`;
}

function createHarness(options = {}) {
  const calls = {
    height: [],
    chunks: [],
    available: [],
    setBlock: [],
    save: [],
    place: [],
    delete: [],
  };
  const snapshots = new Map();
  const world = new Map(options.initialWorld ?? []);
  let setBlockAttempts = 0;

  const ports = {
    getHeightRange(dimensionId) {
      calls.height.push(dimensionId);
      if (options.getHeightRange) {
        return options.getHeightRange(dimensionId, calls);
      }
      return { ok: true, heightRange: { min: -64, max: 319 } };
    },
    checkChunks(dimensionId, bounds) {
      calls.chunks.push({ dimensionId, bounds });
      if (options.checkChunks) {
        return options.checkChunks(dimensionId, bounds, calls);
      }
      return "loaded";
    },
    isBlockAvailable(blockId) {
      calls.available.push(blockId);
      if (options.isBlockAvailable) {
        return options.isBlockAvailable(blockId, calls);
      }
      return blockId === "minecraft:stone";
    },
    setBlock(dimensionId, position, blockId) {
      setBlockAttempts += 1;
      calls.setBlock.push({ dimensionId, position, blockId });
      if (options.setBlock) {
        const result = options.setBlock(dimensionId, position, blockId, setBlockAttempts, calls);
        if (result !== undefined) {
          if (result && result.ok === true) {
            world.set(positionKey(position), blockId);
          }
          return result;
        }
      }
      world.set(positionKey(position), blockId);
      return { ok: true, blockId };
    },
    saveStructure(identifier, dimensionId, bounds) {
      calls.save.push({ identifier, dimensionId, bounds });
      if (options.saveStructure) {
        const result = options.saveStructure(identifier, dimensionId, bounds, calls, snapshots);
        if (result !== undefined) {
          if (result && result.ok === true) {
            snapshots.set(identifier, {
              dimensionId,
              bounds,
              world: new Map(world),
            });
          }
          return result;
        }
      }
      snapshots.set(identifier, {
        dimensionId,
        bounds,
        world: new Map(world),
      });
      return { ok: true, identifier };
    },
    placeStructure(identifier, dimensionId, min) {
      calls.place.push({ identifier, dimensionId, min });
      if (options.placeStructure) {
        const result = options.placeStructure(identifier, dimensionId, min, calls, snapshots);
        if (result !== undefined) {
          return result;
        }
      }
      if (!snapshots.has(identifier)) {
        return {
          ok: false,
          code: "structure_not_found",
          message: `Memory structure ${identifier} is not available`,
        };
      }
      return { ok: true, identifier };
    },
    deleteStructure(identifier) {
      calls.delete.push(identifier);
      if (options.deleteStructure) {
        const result = options.deleteStructure(identifier, calls, snapshots);
        if (result !== undefined) {
          return result;
        }
      }
      const existed = snapshots.delete(identifier);
      return { ok: true, deleted: existed };
    },
  };

  const engine = new TransactionEngine(ports, options.engineOptions ?? {});
  return { engine, ports, calls, snapshots, world };
}

function makeRequest(overrides = {}) {
  return {
    gameMode: "creative",
    dimensionId: OVERWORLD,
    blockId: "minecraft:stone",
    bounds: {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 1, y: 1, z: 1 },
    },
    label: "Test fill",
    ...overrides,
  };
}

function driveToOutcome(engine, maxTicks = 200) {
  let outcome;
  let ticks = 0;
  while (engine.hasActiveFill()) {
    ticks += 1;
    if (ticks > maxTicks) {
      throw new Error("fill did not finish within test tick bound");
    }
    const tick = engine.runTick();
    if (tick.outcome !== undefined) {
      outcome = tick.outcome;
    }
  }
  return { outcome, ticks };
}

function completeFill(engine, request, maxTicks = 200) {
  const started = engine.startFill(request);
  assert.equal(started.ok, true, `startFill failed: ${started.code} ${started.message}`);
  const { outcome, ticks } = driveToOutcome(engine, maxTicks);
  assert.ok(outcome, "fill should produce an outcome");
  return { started, outcome, ticks };
}

function createStoneRegistry() {
  const registry = new BlockRegistry();
  const stoneResult = registry.registerDescriptor({
    id: "minecraft:stone",
    source: "stable-api",
    metadata: {
      source: "stable_api_probe",
      category: "full_solid",
      solidity: "full_cube",
      safeToReplace: false,
      gravityAffected: false,
      interactive: false,
      liquidRelated: false,
    },
  });
  assert.equal(stoneResult.ok, true);
  const dirtResult = registry.registerDescriptor({ id: "minecraft:dirt", source: "stable-api" });
  assert.equal(dirtResult.ok, true);
  return {
    stone: stoneResult.record,
    dirt: dirtResult.record,
  };
}

test("fill preflight saves a before snapshot, runs bounded sliced batches via ticks, captures after snapshot, and records history", () => {
  const { engine, calls, snapshots } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
  });
  const bounds = {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 3, y: 1, z: 1 },
  };
  const started = engine.startFill(
    makeRequest({ bounds, label: "Sliced fill" }),
  );
  assert.equal(started.ok, true);
  assert.equal(Object.isFrozen(started), true);
  assert.equal(started.transactionId, "prismsculpt:ps_tx_1");
  assert.equal(started.jobId, "job-1");
  assert.equal(started.label, "Sliced fill");
  assert.equal(started.blockId, "minecraft:stone");
  assert.equal(started.volume, 16);
  assert.equal(started.heightClamped, false);
  assert.equal("warning" in started, false);
  assert.deepEqual(started.bounds, bounds);

  assert.equal(engine.hasActiveFill(), true);
  assert.equal(engine.getLastFillOutcome(), undefined);
  assert.equal(engine.history.getEntries().length, 0);
  assert.equal(calls.setBlock.length, 0, "no mutation before the first scheduled tick");
  assert.equal(calls.save.length, 1);
  assert.equal(calls.save[0].identifier, "prismsculpt:ps_tx_1_before");
  assert.equal(calls.save[0].dimensionId, OVERWORLD);
  assert.deepEqual(calls.save[0].bounds, bounds);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), true);
  assert.equal(calls.chunks.length, 1);
  assert.equal(calls.chunks[0].dimensionId, OVERWORLD);
  assert.deepEqual(calls.chunks[0].bounds, bounds);
  assert.deepEqual(calls.available, ["minecraft:stone"]);

  const setCountsPerTick = [];
  let outcome;
  for (let guard = 0; guard < 20; guard += 1) {
    if (!engine.hasActiveFill()) {
      break;
    }
    const before = calls.setBlock.length;
    const tick = engine.runTick();
    setCountsPerTick.push(calls.setBlock.length - before);
    assert.equal(Object.isFrozen(tick), true);
    assert.equal(tick.steps <= 1, true);
    if (tick.outcome !== undefined) {
      outcome = tick.outcome;
    }
    if (calls.setBlock.length === 16 && outcome === undefined) {
      // All blocks are applied on the eighth batch; finalization is the next tick.
      assert.equal(engine.hasActiveFill(), true);
      assert.equal(calls.save.length, 1, "after snapshot waits for the finalization tick");
      assert.equal(engine.history.getEntries().length, 0);
    }
  }

  assert.ok(outcome, "fill must finish");
  assert.equal(engine.hasActiveFill(), false);
  assert.equal(engine.getLastFillOutcome(), outcome);
  assert.equal(outcome.ok, true);
  assert.equal(Object.isFrozen(outcome), true);
  assert.equal(outcome.status, "completed");
  assert.equal(outcome.transactionId, "prismsculpt:ps_tx_1");
  assert.equal(outcome.jobId, "job-1");
  assert.equal(outcome.blockId, "minecraft:stone");
  assert.equal(outcome.applied, 16);
  assert.equal(outcome.volume, 16);
  assert.equal(outcome.entry.id, "prismsculpt:ps_tx_1");
  assert.equal(outcome.entry.label, "Sliced fill");
  assert.equal(outcome.entry.dimensionId, OVERWORLD);
  assert.deepEqual(outcome.entry.bounds, bounds);
  assert.equal(outcome.entry.beforeStructureId, "prismsculpt:ps_tx_1_before");
  assert.equal(outcome.entry.afterStructureId, "prismsculpt:ps_tx_1_after");
  assert.equal(outcome.entry.partial, false);
  assert.deepEqual(outcome.deletedSnapshotIds, []);
  assert.deepEqual(outcome.cleanupErrors, []);

  assert.equal(calls.setBlock.length, 16);
  const keys = new Set(calls.setBlock.map((call) => positionKey(call.position)));
  assert.equal(keys.size, 16);
  assert.equal(calls.setBlock.every((call) => call.blockId === "minecraft:stone"), true);
  assert.equal(calls.setBlock.every((call) => call.dimensionId === OVERWORLD), true);
  assert.equal(setCountsPerTick.every((count) => count <= 2), true);
  assert.equal(setCountsPerTick.reduce((sum, count) => sum + count, 0), 16);
  assert.equal(setCountsPerTick.length, 9, "eight batches plus one finalization tick");

  assert.equal(calls.save.length, 2);
  assert.equal(calls.save[1].identifier, "prismsculpt:ps_tx_1_after");
  assert.deepEqual(calls.save[1].bounds, bounds);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), true);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_after"), true);
  assert.equal(calls.delete.length, 0);

  assert.equal(engine.history.canUndo(), true);
  assert.equal(engine.history.canRedo(), false);
  assert.equal(engine.history.getEntries().length, 1);
  assert.equal(engine.canUndo(), true);
  assert.equal(engine.canRedo(), false);

  const idleTick = engine.runTick();
  assert.equal(idleTick.steps, 0);
  assert.equal(idleTick.idle, true);
  assert.equal("outcome" in idleTick, false);
});

test("fill preflight rejects safety and registry failures before saving snapshots or mutating", () => {
  const { stone, dirt } = createStoneRegistry();
  const selection = new SelectionState(OVERWORLD);

  const cases = [
    { name: "permission", request: { gameMode: "survival" }, code: "permission_denied" },
    { name: "spectator", request: { gameMode: "spectator" }, code: "permission_denied" },
    { name: "invalid block id", request: { blockId: "stone" }, code: "invalid_block_id" },
    { name: "invalid dimension", request: { dimensionId: "   " }, code: "invalid_dimension" },
    { name: "invalid label", request: { label: "" }, code: "invalid_label" },
    { name: "invalid bounds", request: { bounds: null }, code: "invalid_bounds" },
    {
      name: "missing bounds and selection",
      request: { bounds: undefined },
      code: "missing_selection",
    },
    {
      name: "missing selection",
      request: { selection: selection.getSelection() },
      code: "missing_selection",
    },
    { name: "cancelled", request: { cancelled: true }, code: "cancelled" },
    {
      name: "outside height",
      request: { bounds: { min: { x: 0, y: 400, z: 0 }, max: { x: 1, y: 401, z: 1 } } },
      code: "outside_height",
    },
    {
      name: "edit limit",
      request: { limits: { maxBlocks: 4 } },
      code: "edit_limit_exceeded",
    },
    {
      name: "height range failure",
      portOptions: {
        getHeightRange: () => ({
          ok: false,
          code: "dimension_unavailable",
          message: "Dimension is not loaded",
        }),
      },
      code: "dimension_unavailable",
    },
    {
      name: "unloaded chunks",
      portOptions: { checkChunks: () => "unloaded" },
      code: "chunks_unloaded",
    },
    {
      name: "unknown chunks",
      portOptions: { checkChunks: () => "unknown" },
      code: "chunks_unknown",
    },
    {
      name: "unavailable block",
      portOptions: { isBlockAvailable: () => false },
      code: "block_unavailable",
    },
    {
      name: "invalid availability result",
      portOptions: { isBlockAvailable: () => "yes" },
      code: "availability_check_failed",
    },
    {
      name: "metadata unverified capability",
      request: { blockRecord: dirt, feature: { capability: "full_cube" } },
      code: "metadata_unverified",
    },
    {
      name: "unsupported capability",
      request: { blockRecord: stone, feature: { capability: "safe_replace" } },
      code: "unsupported_capability",
    },
    {
      name: "colour-critical unverified",
      request: {
        blockRecord: stone,
        feature: { capability: "full_cube", colorCritical: true },
      },
      code: "color_unverified",
    },
    {
      name: "invalid slice config",
      request: { sliceConfig: { x: 0, y: 1, z: 1, maxBlocksPerTick: 1 } },
      code: "invalid_slice_config",
    },
    {
      name: "invalid cancellation callback",
      request: { isCancelled: "yes" },
      code: "invalid_cancellation_callback",
    },
  ];

  for (const testCase of cases) {
    const { engine, calls } = createHarness(testCase.portOptions ?? {});
    let request = makeRequest(testCase.request);
    if (testCase.name === "missing selection") {
      request = makeRequest({ bounds: undefined, selection: testCase.request.selection });
    }
    if (testCase.name === "missing bounds and selection") {
      request = makeRequest({ bounds: undefined });
    }
    const result = engine.startFill(request);
    assert.equal(result.ok, false, `expected preflight failure for ${testCase.name}`);
    assert.equal(result.code, testCase.code, `unexpected code for ${testCase.name}`);
    assert.equal(result.message.length > 0, true);
    assert.equal(Object.isFrozen(result), true);
    assert.equal(calls.save.length, 0, `${testCase.name} must not save before preflight passes`);
    assert.equal(calls.setBlock.length, 0, `${testCase.name} must not mutate`);
    assert.equal(engine.hasActiveFill(), false);
    assert.equal(engine.history.getEntries().length, 0);
  }

  // Incomplete selection is rejected before snapshot capture too.
  selection.setCorner("pos1", { x: 0, y: 0, z: 0 });
  {
    const { engine, calls } = createHarness();
    const result = engine.startFill(
      makeRequest({ bounds: undefined, selection: selection.getSelection() }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, "incomplete_selection");
    assert.equal(calls.save.length, 0);
  }

  // Selection bounds are usable when bounds are omitted; explicit matching selection also works.
  selection.setCorner("pos2", { x: 1, y: 1, z: 1 });
  {
    const { engine } = createHarness({ engineOptions: { workSliceConfig: SMALL_SLICE } });
    const started = engine.startFill(
      makeRequest({ bounds: undefined, selection: selection.getSelection() }),
    );
    assert.equal(started.ok, true);
    assert.deepEqual(started.bounds, {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 1, y: 1, z: 1 },
    });
  }
});

test("starting a second fill while one is active is rejected without another snapshot", () => {
  const { engine, calls } = createHarness({ engineOptions: { workSliceConfig: SMALL_SLICE } });
  const first = engine.startFill(makeRequest());
  assert.equal(first.ok, true);
  const second = engine.startFill(makeRequest());
  assert.equal(second.ok, false);
  assert.equal(second.code, "fill_in_progress");
  assert.equal(calls.save.length, 1);
  assert.equal(calls.setBlock.length, 0);
  const cancelled = engine.cancelActiveFill();
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.code, "cancelled");
  assert.equal(cancelled.rolledBack, true);
  assert.equal(engine.hasActiveFill(), false);
});

test("fill preflight clamps partially out-of-height bounds with warning and records clamped bounds", () => {
  const { engine, calls } = createHarness({ engineOptions: { workSliceConfig: SINGLE_SLICE } });
  const bounds = {
    min: { x: 2, y: -70, z: 3 },
    max: { x: 2, y: -64, z: 3 },
  };
  const started = engine.startFill(makeRequest({ bounds }));
  assert.equal(started.ok, true);
  assert.equal(started.heightClamped, true);
  assert.match(started.warning, /height|clamp/i);
  assert.deepEqual(started.bounds, {
    min: { x: 2, y: -64, z: 3 },
    max: { x: 2, y: -64, z: 3 },
  });
  assert.equal(started.volume, 1);
  assert.deepEqual(calls.save[0].bounds, started.bounds);
  assert.deepEqual(calls.chunks[0].bounds, started.bounds);
  const { outcome } = driveToOutcome(engine);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.heightClamped, true);
  assert.match(outcome.warning, /height|clamp/i);
  assert.deepEqual(outcome.entry.bounds, started.bounds);
  assert.equal(outcome.applied, 1);
});

test("before-snapshot failure returns a structured error, performs no mutation, and leaves the queue idle", () => {
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
    saveStructure(identifier) {
      if (identifier.endsWith("_before")) {
        return {
          ok: false,
          code: "structure_save_failed",
          message: "Simulated memory snapshot failure",
        };
      }
      return undefined;
    },
  });
  const result = engine.startFill(makeRequest());
  assert.equal(result.ok, false);
  assert.equal(result.code, "snapshot_before_failed");
  assert.match(result.message, /snapshot|Simulated memory snapshot failure/i);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(calls.save.length, 1);
  assert.equal(calls.setBlock.length, 0);
  assert.equal(engine.hasActiveFill(), false);
  assert.equal(engine.history.getEntries().length, 0);
  assert.equal(engine.getLastFillOutcome(), undefined);
  const idle = engine.runTick();
  assert.equal(idle.steps, 0);
  assert.equal(idle.idle, true);
  assert.equal(calls.save.length, 1);
  assert.equal(calls.delete.length, 0);
});

test("a mid-job setBlock failure triggers rollback via the before snapshot and reports rolledBack", () => {
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
    setBlock(dimensionId, position, blockId, attempt) {
      if (attempt === 3) {
        return { ok: false, code: "set_block_failed", message: "Simulated setBlock failure" };
      }
      return undefined;
    },
  });
  const started = engine.startFill(makeRequest());
  assert.equal(started.ok, true);
  const { outcome, ticks } = driveToOutcome(engine);
  assert.ok(outcome);
  assert.equal(ticks, 2, "failure occurs in the second batch");
  assert.equal(outcome.ok, false);
  assert.equal(outcome.status, "rolled_back");
  assert.equal(outcome.code, "set_block_failed");
  assert.match(outcome.message, /Simulated setBlock failure/i);
  assert.equal(outcome.rolledBack, true);
  assert.equal(outcome.partial, false);
  assert.equal(outcome.applied, 2);
  assert.equal(outcome.transactionId, started.transactionId);
  assert.equal(Object.isFrozen(outcome), true);

  assert.equal(calls.setBlock.length, 3);
  assert.equal(calls.place.length, 1);
  assert.equal(calls.place[0].identifier, "prismsculpt:ps_tx_1_before");
  assert.equal(calls.place[0].dimensionId, OVERWORLD);
  assert.deepEqual(calls.place[0].min, { x: 0, y: 0, z: 0 });
  assert.deepEqual(calls.save.map((call) => call.identifier), ["prismsculpt:ps_tx_1_before"]);
  assert.deepEqual(calls.delete, ["prismsculpt:ps_tx_1_before"]);
  assert.equal(engine.history.getEntries().length, 0);
  assert.equal(engine.history.canUndo(), false);
  assert.equal(engine.hasActiveFill(), false);
  assert.equal(engine.getLastFillOutcome(), outcome);
});

test("cancelActiveFill rolls back mid-job edits, cleans up the before snapshot, and never resumes", () => {
  const { engine, calls } = createHarness({ engineOptions: { workSliceConfig: SMALL_SLICE } });
  const started = engine.startFill(makeRequest());
  assert.equal(started.ok, true);
  const tick1 = engine.runTick();
  assert.equal(tick1.steps, 1);
  assert.equal(calls.setBlock.length, 2);
  assert.equal(engine.hasActiveFill(), true);

  const cancelled = engine.cancelActiveFill();
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.status, "rolled_back");
  assert.equal(cancelled.code, "cancelled");
  assert.equal(cancelled.rolledBack, true);
  assert.equal(cancelled.partial, false);
  assert.equal(cancelled.applied, 2);
  assert.equal(calls.place.length, 1);
  assert.equal(calls.place[0].identifier, "prismsculpt:ps_tx_1_before");
  assert.deepEqual(calls.delete, ["prismsculpt:ps_tx_1_before"]);
  assert.equal(calls.save.length, 1);
  assert.equal(engine.hasActiveFill(), false);
  assert.equal(engine.history.getEntries().length, 0);

  const after = engine.runTick();
  assert.equal(after.steps, 0);
  assert.equal(after.idle, true);
  assert.equal(calls.setBlock.length, 2);
  assert.equal(calls.place.length, 1);

  const noActive = engine.cancelActiveFill();
  assert.equal(noActive.ok, false);
  assert.equal(noActive.code, "no_active_fill");
});

test("cancelling a queued fill before its first tick still cleans up the before snapshot", () => {
  const { engine, calls, snapshots } = createHarness({ engineOptions: { workSliceConfig: SMALL_SLICE } });
  const started = engine.startFill(makeRequest());
  assert.equal(started.ok, true);
  assert.equal(calls.setBlock.length, 0);
  const cancelled = engine.cancelActiveFill();
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.code, "cancelled");
  assert.equal(cancelled.rolledBack, true);
  assert.equal(cancelled.applied, 0);
  assert.equal(calls.setBlock.length, 0);
  assert.equal(calls.place.length, 1);
  assert.equal(calls.place[0].identifier, "prismsculpt:ps_tx_1_before");
  assert.deepEqual(calls.delete, ["prismsculpt:ps_tx_1_before"]);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), false);
  assert.equal(engine.hasActiveFill(), false);
  assert.equal(engine.runTick().steps, 0);
});

test("external isCancelled aborts between bounded steps and rolls back", () => {
  let cancelled = false;
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
  });
  const started = engine.startFill(makeRequest({ isCancelled: () => cancelled }));
  assert.equal(started.ok, true);
  engine.runTick();
  assert.equal(calls.setBlock.length, 2);
  cancelled = true;
  const { outcome, ticks } = driveToOutcome(engine);
  assert.ok(outcome);
  assert.equal(ticks, 1);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.code, "cancelled");
  assert.equal(outcome.rolledBack, true);
  assert.equal(outcome.partial, false);
  assert.equal(outcome.applied, 2);
  assert.equal(calls.setBlock.length, 2);
  assert.equal(calls.place.length, 1);
  assert.deepEqual(calls.delete, ["prismsculpt:ps_tx_1_before"]);
  assert.equal(engine.history.getEntries().length, 0);
});

test("rollback failure preserves the before snapshot, saves a recovery after snapshot, and records a partial history entry", () => {
  const { engine, calls, snapshots } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
    setBlock(dimensionId, position, blockId, attempt) {
      if (attempt === 3) {
        return { ok: false, code: "set_block_failed", message: "Simulated mutation failure" };
      }
      return undefined;
    },
    placeStructure() {
      return {
        ok: false,
        code: "structure_place_failed",
        message: "Simulated rollback failure",
      };
    },
  });
  const started = engine.startFill(makeRequest());
  assert.equal(started.ok, true);
  const { outcome } = driveToOutcome(engine);
  assert.ok(outcome);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.status, "partial");
  assert.equal(outcome.code, "rollback_failed");
  assert.equal(outcome.rolledBack, false);
  assert.equal(outcome.partial, true);
  assert.equal(outcome.recoverySnapshotId, "prismsculpt:ps_tx_1_before");
  assert.equal(outcome.recoveryAfterSnapshotId, "prismsculpt:ps_tx_1_after");
  assert.equal(outcome.applied, 2);
  assert.match(outcome.message, /rollback|recovery|preserved/i);
  assert.equal(outcome.rollbackError.code, "structure_place_failed");
  assert.equal(outcome.cause.code, "set_block_failed");
  assert.equal(Object.isFrozen(outcome), true);

  assert.deepEqual(calls.save.map((call) => call.identifier), [
    "prismsculpt:ps_tx_1_before",
    "prismsculpt:ps_tx_1_after",
  ]);
  assert.equal(calls.place.length, 1);
  assert.equal(calls.place[0].identifier, "prismsculpt:ps_tx_1_before");
  assert.equal(calls.delete.includes("prismsculpt:ps_tx_1_before"), false);
  assert.equal(calls.delete.includes("prismsculpt:ps_tx_1_after"), false);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), true);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_after"), true);

  assert.equal(outcome.entry.id, "prismsculpt:ps_tx_1");
  assert.equal(outcome.entry.partial, true);
  assert.equal(outcome.entry.beforeStructureId, "prismsculpt:ps_tx_1_before");
  assert.equal(outcome.entry.afterStructureId, "prismsculpt:ps_tx_1_after");
  assert.deepEqual(outcome.entry.bounds, started.bounds);
  assert.equal(engine.history.getEntries().length, 1);
  assert.equal(engine.history.canUndo(), true);
  assert.equal(engine.history.peekUndo().partial, true);
  assert.equal(engine.hasActiveFill(), false);
});

test("rollback and recovery-after-save failure still preserves the before snapshot and partial history entry", () => {
  const { engine, calls, snapshots } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
    setBlock(dimensionId, position, blockId, attempt) {
      if (attempt === 3) {
        return { ok: false, code: "set_block_failed", message: "Mutation failed" };
      }
      return undefined;
    },
    saveStructure(identifier) {
      if (identifier.endsWith("_after")) {
        return {
          ok: false,
          code: "structure_save_failed",
          message: "After recovery save failed",
        };
      }
      return undefined;
    },
    placeStructure() {
      return {
        ok: false,
        code: "structure_place_failed",
        message: "Rollback place failed",
      };
    },
  });
  const started = engine.startFill(makeRequest());
  assert.equal(started.ok, true);
  const { outcome } = driveToOutcome(engine);
  assert.ok(outcome);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.status, "partial");
  assert.equal(outcome.code, "rollback_failed");
  assert.equal(outcome.rolledBack, false);
  assert.equal(outcome.partial, true);
  assert.equal(outcome.recoverySnapshotId, "prismsculpt:ps_tx_1_before");
  assert.equal("recoveryAfterSnapshotId" in outcome, false);
  assert.equal(outcome.recoveryAfterError.code, "structure_save_failed");
  assert.match(outcome.message, /rollback|recovery|preserved/i);
  assert.equal(calls.save.length, 2);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), true);
  assert.equal(calls.delete.length, 0);
  assert.equal(engine.history.getEntries().length, 1);
  assert.equal(engine.history.peekUndo().partial, true);
});

test("after-snapshot failure rolls back safely; if rollback also fails the snapshot is preserved with a partial entry", () => {
  {
    const { engine, calls } = createHarness({
      engineOptions: { workSliceConfig: SMALL_SLICE },
      saveStructure(identifier) {
        if (identifier.endsWith("_after")) {
          return {
            ok: false,
            code: "structure_save_failed",
            message: "After snapshot failed",
          };
        }
        return undefined;
      },
    });
    const started = engine.startFill(makeRequest());
    assert.equal(started.ok, true);
    const { outcome } = driveToOutcome(engine);
    assert.ok(outcome);
    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, "after_snapshot_failed");
    assert.equal(outcome.status, "rolled_back");
    assert.equal(outcome.rolledBack, true);
    assert.equal(outcome.partial, false);
    assert.equal(outcome.applied, 8);
    assert.match(outcome.message, /after snapshot|rolled back/i);
    assert.equal(calls.place.length, 1);
    assert.equal(calls.place[0].identifier, "prismsculpt:ps_tx_1_before");
    assert.deepEqual(calls.delete, ["prismsculpt:ps_tx_1_before"]);
    assert.equal(engine.history.getEntries().length, 0);
  }

  {
    const { engine, calls, snapshots } = createHarness({
      engineOptions: { workSliceConfig: SMALL_SLICE },
      saveStructure(identifier) {
        if (identifier.endsWith("_after")) {
          return {
            ok: false,
            code: "structure_save_failed",
            message: "After snapshot failed",
          };
        }
        return undefined;
      },
      placeStructure() {
        return {
          ok: false,
          code: "structure_place_failed",
          message: "Rollback place failed",
        };
      },
    });
    const started = engine.startFill(makeRequest());
    assert.equal(started.ok, true);
    const { outcome } = driveToOutcome(engine);
    assert.ok(outcome);
    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, "rollback_failed");
    assert.equal(outcome.status, "partial");
    assert.equal(outcome.rolledBack, false);
    assert.equal(outcome.partial, true);
    assert.equal(outcome.cause.code, "after_snapshot_failed");
    assert.equal(outcome.recoverySnapshotId, "prismsculpt:ps_tx_1_before");
    assert.equal(calls.delete.includes("prismsculpt:ps_tx_1_before"), false);
    assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), true);
    assert.equal(engine.history.getEntries().length, 1);
    assert.equal(engine.history.peekUndo().partial, true);
  }
});

test("evicted and failed-cleanup snapshots are deleted via the port when history is bounded", () => {
  {
    const { engine, calls, snapshots } = createHarness({
      engineOptions: { maxEntries: 1, workSliceConfig: SINGLE_SLICE },
    });
    const first = completeFill(engine, makeRequest({ label: "First" }));
    assert.equal(first.outcome.ok, true);
    const second = completeFill(engine, makeRequest({ label: "Second" }));
    assert.equal(second.outcome.ok, true);
    assert.equal(second.outcome.transactionId, "prismsculpt:ps_tx_2");
    assert.deepEqual(second.outcome.deletedSnapshotIds, [
      "prismsculpt:ps_tx_1_before",
      "prismsculpt:ps_tx_1_after",
    ]);
    assert.deepEqual(second.outcome.cleanupErrors, []);
    assert.deepEqual(calls.delete, [
      "prismsculpt:ps_tx_1_before",
      "prismsculpt:ps_tx_1_after",
    ]);
    assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), false);
    assert.equal(snapshots.has("prismsculpt:ps_tx_1_after"), false);
    assert.equal(snapshots.has("prismsculpt:ps_tx_2_before"), true);
    assert.equal(snapshots.has("prismsculpt:ps_tx_2_after"), true);
    assert.deepEqual(engine.history.getEntries().map((entry) => entry.id), [
      "prismsculpt:ps_tx_2",
    ]);
  }

  {
    const { engine, calls } = createHarness({
      engineOptions: { maxEntries: 1, workSliceConfig: SINGLE_SLICE },
      deleteStructure(identifier) {
        if (identifier === "prismsculpt:ps_tx_1_after") {
          return {
            ok: false,
            code: "structure_delete_failed",
            message: "Simulated cleanup failure",
          };
        }
        return undefined;
      },
    });
    const first = completeFill(engine, makeRequest({ label: "First" }));
    assert.equal(first.outcome.ok, true);
    const second = completeFill(engine, makeRequest({ label: "Second" }));
    assert.equal(second.outcome.ok, true);
    assert.deepEqual(second.outcome.deletedSnapshotIds, [
      "prismsculpt:ps_tx_1_before",
      "prismsculpt:ps_tx_1_after",
    ]);
    assert.equal(second.outcome.cleanupErrors.length, 1);
    assert.equal(second.outcome.cleanupErrors[0].id, "prismsculpt:ps_tx_1_after");
    assert.equal(second.outcome.cleanupErrors[0].code, "structure_delete_failed");
    assert.equal(calls.delete.length, 2);
  }
});

test("fill history cleanup deletes redo-branch snapshots when a new fill records after undo", () => {
  const { engine, calls } = createHarness({
    engineOptions: { maxEntries: 4, workSliceConfig: SINGLE_SLICE },
  });
  const bounds1 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  const bounds2 = { min: { x: 0, y: 0, z: 1 }, max: { x: 0, y: 0, z: 1 } };
  const bounds3 = { min: { x: 0, y: 0, z: 2 }, max: { x: 0, y: 0, z: 2 } };
  completeFill(engine, makeRequest({ bounds: bounds1, label: "First" }));
  completeFill(engine, makeRequest({ bounds: bounds2, label: "Second" }));
  const undo = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(undo.ok, true);
  const third = completeFill(engine, makeRequest({ bounds: bounds3, label: "Third" }));
  assert.equal(third.outcome.ok, true);
  assert.deepEqual(third.outcome.deletedSnapshotIds, [
    "prismsculpt:ps_tx_2_before",
    "prismsculpt:ps_tx_2_after",
  ]);
  assert.deepEqual(calls.delete, [
    "prismsculpt:ps_tx_2_before",
    "prismsculpt:ps_tx_2_after",
  ]);
  assert.deepEqual(engine.history.getEntries().map((entry) => entry.id), [
    "prismsculpt:ps_tx_1",
    "prismsculpt:ps_tx_3",
  ]);
  assert.equal(engine.canRedo(), false);
});

test("undo and redo restore snapshots, move pointers only on success, and surface permission, dimension, chunk, height, and place failures safely", () => {
  let heightResult = { ok: true, heightRange: { min: -64, max: 319 } };
  let chunkStatus = "loaded";
  let placeOverride;
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SINGLE_SLICE },
    getHeightRange: () => heightResult,
    checkChunks: () => chunkStatus,
    placeStructure(identifier) {
      if (placeOverride) {
        return placeOverride(identifier);
      }
      return undefined;
    },
  });

  const bounds1 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  const bounds2 = { min: { x: 1, y: 2, z: 3 }, max: { x: 1, y: 2, z: 3 } };
  const fill1 = completeFill(engine, makeRequest({ bounds: bounds1, label: "First" }));
  const fill2 = completeFill(engine, makeRequest({ bounds: bounds2, label: "Second" }));
  assert.equal(fill1.outcome.ok, true);
  assert.equal(fill2.outcome.ok, true);
  assert.equal(calls.place.length, 0);

  const undo1 = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(undo1.ok, true);
  assert.equal(Object.isFrozen(undo1), true);
  assert.equal(undo1.direction, "undo");
  assert.equal(undo1.entry.id, "prismsculpt:ps_tx_2");
  assert.equal(undo1.restoredSnapshotId, "prismsculpt:ps_tx_2_before");
  assert.equal(undo1.canUndo, true);
  assert.equal(undo1.canRedo, true);
  assert.deepEqual(calls.place[calls.place.length - 1], {
    identifier: "prismsculpt:ps_tx_2_before",
    dimensionId: OVERWORLD,
    min: bounds2.min,
  });

  const undo2 = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(undo2.ok, true);
  assert.equal(undo2.entry.id, "prismsculpt:ps_tx_1");
  assert.equal(undo2.restoredSnapshotId, "prismsculpt:ps_tx_1_before");
  assert.equal(undo2.canUndo, false);
  assert.equal(undo2.canRedo, true);
  assert.deepEqual(calls.place[calls.place.length - 1], {
    identifier: "prismsculpt:ps_tx_1_before",
    dimensionId: OVERWORLD,
    min: bounds1.min,
  });

  const nothingToUndo = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(nothingToUndo.ok, false);
  assert.equal(nothingToUndo.code, "nothing_to_undo");
  assert.equal(calls.place.length, 2);

  const redo1 = engine.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(redo1.ok, true);
  assert.equal(redo1.direction, "redo");
  assert.equal(redo1.entry.id, "prismsculpt:ps_tx_1");
  assert.equal(redo1.restoredSnapshotId, "prismsculpt:ps_tx_1_after");
  assert.deepEqual(calls.place[calls.place.length - 1], {
    identifier: "prismsculpt:ps_tx_1_after",
    dimensionId: OVERWORLD,
    min: bounds1.min,
  });

  // Permission failure leaves the pointer unchanged and does not call place.
  const placeCountBeforePermission = calls.place.length;
  const deniedUndo = engine.undo({ gameMode: "survival", dimensionId: OVERWORLD });
  assert.equal(deniedUndo.ok, false);
  assert.equal(deniedUndo.code, "permission_denied");
  const deniedRedo = engine.redo({ gameMode: "adventure", dimensionId: OVERWORLD });
  assert.equal(deniedRedo.ok, false);
  assert.equal(deniedRedo.code, "permission_denied");
  const deniedMalformed = engine.undo(null);
  assert.equal(deniedMalformed.ok, false);
  assert.equal(deniedMalformed.code, "invalid_request");
  assert.equal(calls.place.length, placeCountBeforePermission);
  assert.equal(engine.history.peekRedo().id, "prismsculpt:ps_tx_2");

  // Dimension mismatch/invalid dimension do not move the pointer.
  const mismatch = engine.redo({ gameMode: "creative", dimensionId: "minecraft:nether" });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "dimension_mismatch");
  assert.match(mismatch.message, /dimension/i);
  const badDimension = engine.undo({ gameMode: "creative", dimensionId: "   " });
  assert.equal(badDimension.ok, false);
  assert.equal(badDimension.code, "invalid_dimension");
  assert.equal(calls.place.length, placeCountBeforePermission);

  // Chunk failures leave pointer unchanged.
  chunkStatus = "unloaded";
  const unloadedUndo = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(unloadedUndo.ok, false);
  assert.equal(unloadedUndo.code, "chunks_unloaded");
  chunkStatus = "unknown";
  const unknownRedo = engine.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(unknownRedo.ok, false);
  assert.equal(unknownRedo.code, "chunks_unknown");
  assert.equal(calls.place.length, placeCountBeforePermission);
  assert.equal(engine.history.peekRedo().id, "prismsculpt:ps_tx_2");
  chunkStatus = "loaded";

  // Height range failures leave pointer unchanged.
  heightResult = { ok: true, heightRange: { min: 200, max: 300 } };
  const outside = engine.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(outside.ok, false);
  assert.equal(outside.code, "outside_height");
  heightResult = { ok: false, code: "dimension_unavailable", message: "Dimension missing" };
  const heightUnavailable = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(heightUnavailable.ok, false);
  assert.equal(heightUnavailable.code, "dimension_unavailable");
  heightResult = { ok: true, heightRange: { min: 10, max: 5 } };
  const invalidHeight = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(invalidHeight.ok, false);
  assert.equal(invalidHeight.code, "invalid_height_range");
  assert.equal(calls.place.length, placeCountBeforePermission);
  heightResult = { ok: true, heightRange: { min: -64, max: 319 } };

  // Failed place leaves pointer unchanged; retry succeeds.
  placeOverride = () => ({
    ok: false,
    code: "structure_not_found",
    message: "Memory snapshot missing",
  });
  const failedPlace = engine.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(failedPlace.ok, false);
  assert.equal(failedPlace.code, "structure_not_found");
  assert.equal(engine.history.peekRedo().id, "prismsculpt:ps_tx_2");
  assert.equal(engine.history.canUndo(), true);
  placeOverride = undefined;

  const retried = engine.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(retried.ok, true);
  assert.equal(retried.restoredSnapshotId, "prismsculpt:ps_tx_2_after");
  assert.equal(retried.canRedo, false);
  assert.equal(engine.history.peekUndo().id, "prismsculpt:ps_tx_2");

  const nothingToRedo = engine.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(nothingToRedo.ok, false);
  assert.equal(nothingToRedo.code, "nothing_to_redo");

  // A fresh engine reports nothing to undo.
  const fresh = createHarness().engine;
  const freshUndo = fresh.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(freshUndo.ok, false);
  assert.equal(freshUndo.code, "nothing_to_undo");
  const freshRedo = fresh.redo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(freshRedo.ok, false);
  assert.equal(freshRedo.code, "nothing_to_redo");
});

test("history operations are rejected while a fill is active and work after it finishes", () => {
  const { engine, calls, snapshots } = createHarness({
    engineOptions: { workSliceConfig: SINGLE_SLICE },
  });
  completeFill(engine, makeRequest({ bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }, label: "First" }));
  const active = engine.startFill(
    makeRequest({ bounds: { min: { x: 1, y: 0, z: 0 }, max: { x: 1, y: 0, z: 0 } }, label: "Second" }),
  );
  assert.equal(active.ok, true);
  const placeBefore = calls.place.length;
  const deleteBefore = calls.delete.length;
  const entriesBefore = engine.history.getEntries().map((entry) => entry.id);

  for (const operation of ["undo", "redo"]) {
    const result = engine[operation]({ gameMode: "creative", dimensionId: OVERWORLD });
    assert.equal(result.ok, false);
    assert.equal(result.code, "fill_in_progress");
    assert.match(result.message, /fill/i);
  }
  const preview = engine.previewHistory("undo", { gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(preview.ok, false);
  assert.equal(preview.code, "fill_in_progress");
  const cleared = engine.clearHistory();
  assert.equal(cleared.ok, false);
  assert.equal(cleared.code, "fill_in_progress");
  assert.equal(calls.place.length, placeBefore);
  assert.equal(calls.delete.length, deleteBefore);
  assert.deepEqual(engine.history.getEntries().map((entry) => entry.id), entriesBefore);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_before"), true);
  assert.equal(snapshots.has("prismsculpt:ps_tx_1_after"), true);
  assert.equal(snapshots.has("prismsculpt:ps_tx_2_before"), true);

  const { outcome } = driveToOutcome(engine);
  assert.equal(outcome.ok, true);
  const undone = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(undone.ok, true);
  assert.equal(undone.entry.id, "prismsculpt:ps_tx_2");
  const clearedAfter = engine.clearHistory();
  assert.equal(clearedAfter.ok, true);
  assert.equal(engine.history.getEntries().length, 0);
});

test("history jobs preview without mutation, yield before applying, and report the finished result", () => {
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SINGLE_SLICE },
  });
  completeFill(engine, makeRequest({ bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }, label: "Job fill" }));
  const placeBefore = calls.place.length;
  const preview = engine.previewHistory("undo", { gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(preview.ok, true);
  assert.equal(preview.direction, "undo");
  assert.equal(preview.entry.id, "prismsculpt:ps_tx_1");
  assert.equal(preview.restoredSnapshotId, "prismsculpt:ps_tx_1_before");
  assert.equal(calls.place.length, placeBefore, "preview must not restore the snapshot");
  assert.equal(engine.canUndo(), true);

  const generator = engine.createHistoryJobGenerator("undo", {
    gameMode: "creative",
    dimensionId: OVERWORLD,
  });
  const first = generator.next();
  assert.equal(first.done, false);
  assert.equal(first.value.phase, "starting");
  assert.equal(first.value.direction, "undo");
  assert.equal(calls.place.length, placeBefore, "job must yield before restoring the snapshot");
  assert.equal(engine.canUndo(), true);

  const second = generator.next();
  assert.equal(second.done, false);
  assert.equal(second.value.phase, "finished");
  assert.equal(second.value.result.ok, true);
  assert.equal(second.value.result.restoredSnapshotId, "prismsculpt:ps_tx_1_before");
  assert.equal(calls.place.length, placeBefore + 1);
  assert.equal(engine.canUndo(), false);
  assert.equal(engine.canRedo(), true);
  assert.equal(generator.next().done, true);

  const redoGenerator = engine.createHistoryJobGenerator("redo", {
    gameMode: "creative",
    dimensionId: OVERWORLD,
  });
  assert.equal(redoGenerator.next().value.phase, "starting");
  const redoFinished = redoGenerator.next();
  assert.equal(redoFinished.value.phase, "finished");
  assert.equal(redoFinished.value.result.ok, true);
  assert.equal(redoFinished.value.result.restoredSnapshotId, "prismsculpt:ps_tx_1_after");
  assert.equal(redoFinished.value.result.canRedo, false);
  assert.equal(redoGenerator.next().done, true);

  const failedGenerator = engine.createHistoryJobGenerator("redo", {
    gameMode: "creative",
    dimensionId: OVERWORLD,
  });
  assert.equal(failedGenerator.next().value.phase, "starting");
  const failedFinished = failedGenerator.next();
  assert.equal(failedFinished.value.phase, "finished");
  assert.equal(failedFinished.value.result.ok, false);
  assert.equal(failedFinished.value.result.code, "nothing_to_redo");
  assert.equal(failedGenerator.next().done, true);
});

test("clearHistory deletes every recorded snapshot through the port and resets pointers", () => {
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SINGLE_SLICE },
  });
  completeFill(engine, makeRequest({ label: "First" }));
  completeFill(engine, makeRequest({ label: "Second" }));
  const cleared = engine.clearHistory();
  assert.equal(cleared.ok, true);
  assert.equal(Object.isFrozen(cleared), true);
  assert.deepEqual(cleared.snapshotIds, [
    "prismsculpt:ps_tx_1_before",
    "prismsculpt:ps_tx_1_after",
    "prismsculpt:ps_tx_2_before",
    "prismsculpt:ps_tx_2_after",
  ]);
  assert.deepEqual(cleared.cleanupErrors, []);
  assert.deepEqual(calls.delete, cleared.snapshotIds);
  assert.equal(engine.canUndo(), false);
  assert.equal(engine.canRedo(), false);
  assert.equal(engine.history.getEntries().length, 0);

  const secondClear = engine.clearHistory();
  assert.equal(secondClear.ok, true);
  assert.deepEqual(secondClear.snapshotIds, []);
  assert.equal(calls.delete.length, 4);
});

test("createFillJobGenerator performs exactly one bounded engine tick per next() and completes when idle", () => {
  const { engine, calls } = createHarness({
    engineOptions: { workSliceConfig: SMALL_SLICE },
  });
  const idleGenerator = engine.createFillJobGenerator();
  assert.equal(idleGenerator.next().done, true);

  const started = engine.startFill(makeRequest());
  assert.equal(started.ok, true);
  const generator = engine.createFillJobGenerator();
  const setCounts = [];
  let nextResult = generator.next();
  let iterations = 0;
  while (!nextResult.done) {
    iterations += 1;
    assert.equal(iterations <= 20, true);
    assert.equal(engine.hasActiveFill(), iterations < 5);
    nextResult = generator.next();
  }
  // Per-tick counts are captured by wrapping runTick through calls length snapshots in a separate engine below.
  assert.equal(engine.hasActiveFill(), false);
  assert.equal(engine.getLastFillOutcome().ok, true);
  assert.equal(calls.setBlock.length, 8);

  const bounded = createHarness({ engineOptions: { workSliceConfig: SMALL_SLICE } });
  assert.equal(bounded.engine.startFill(makeRequest()).ok, true);
  const boundedGenerator = bounded.engine.createFillJobGenerator();
  let done = false;
  while (!done) {
    const before = bounded.calls.setBlock.length;
    const step = boundedGenerator.next();
    done = step.done;
    const applied = bounded.calls.setBlock.length - before;
    assert.equal(applied <= 2, true, "each generator step performs at most one batch");
    assert.equal(applied > 0 || done || bounded.engine.getLastFillOutcome() !== undefined, true);
    setCounts.push(applied);
  }
  assert.equal(setCounts.reduce((sum, count) => sum + count, 0), 8);
  assert.equal(bounded.engine.hasActiveFill(), false);
});

test("engine accepts selection summaries and validates its constructor options", () => {
  assert.throws(() => new TransactionEngine(null), /ports|object/i);
  assert.throws(
    () => new TransactionEngine(createHarness().ports, { workSliceConfig: { x: 0, y: 1, z: 1, maxBlocksPerTick: 1 } }),
    /slice|positive|integer/i,
  );
  assert.throws(
    () => new TransactionEngine(createHarness().ports, { maxEntries: 0 }),
    /maxEntries|positive|integer/i,
  );

  const { engine } = createHarness({ engineOptions: { workSliceConfig: SINGLE_SLICE } });
  const selection = new SelectionState(OVERWORLD);
  selection.setCorner("pos1", { x: 2, y: 4, z: 6 });
  selection.setCorner("pos2", { x: 2, y: 4, z: 6 });
  const summary = selection.getSelection();
  const started = engine.startFill(
    makeRequest({ bounds: summary.bounds, selection: summary }),
  );
  assert.equal(started.ok, true);
  const { outcome } = driveToOutcome(engine);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.applied, 1);
  assert.deepEqual(outcome.entry.bounds, {
    min: { x: 2, y: 4, z: 6 },
    max: { x: 2, y: 4, z: 6 },
  });
});

test("fill blockMap applies per-position blocks while uniform blockId remains the fallback", () => {
  const { engine, calls, world } = createHarness({
    isBlockAvailable: (id) => id === "minecraft:stone" || id === "minecraft:dirt",
    engineOptions: { workSliceConfig: SINGLE_SLICE },
  });
  const bounds = {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 1, y: 0, z: 0 },
  };
  const blockMap = {
    "0,0,0": "minecraft:dirt",
    "1,0,0": "minecraft:stone",
  };
  const started = engine.startFill(
    makeRequest({ bounds, blockId: "minecraft:stone", blockMap, label: "Mixed fill" }),
  );
  assert.equal(started.ok, true, `startFill failed: ${started.code} ${started.message}`);
  assert.equal(started.blockId, "minecraft:stone");
  const { outcome } = driveToOutcome(engine);
  assert.ok(outcome);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.applied, 2);
  assert.deepEqual(
    calls.setBlock.map((call) => [positionKey(call.position), call.blockId]),
    [
      ["0,0,0", "minecraft:dirt"],
      ["1,0,0", "minecraft:stone"],
    ],
  );
  assert.equal(world.get("0,0,0"), "minecraft:dirt");
  assert.equal(world.get("1,0,0"), "minecraft:stone");

  const undone = engine.undo({ gameMode: "creative", dimensionId: OVERWORLD });
  assert.equal(undone.ok, true);
  assert.equal(undone.restoredSnapshotId, "prismsculpt:ps_tx_1_before");
});

test("fill blockMap rejects malformed keys, invalid ids, out-of-bounds positions, and unavailable blocks before mutation", () => {
  const { engine, calls } = createHarness({
    isBlockAvailable: (id) => id === "minecraft:stone" || id === "minecraft:dirt",
  });
  const request = (blockMap) =>
    makeRequest({
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      blockMap,
    });

  for (const [blockMap, code] of [
    [[], "invalid_block_map"],
    [{ "0,0,0": "stone" }, "invalid_block_id"],
    [{ "a,0,0": "minecraft:dirt" }, "invalid_block_map_position"],
    [{ "1,0,0": "minecraft:dirt" }, "block_map_out_of_bounds"],
    [{ "0,0,0": "minecraft:gold_block" }, "block_unavailable"],
  ]) {
    const result = engine.startFill(request(blockMap));
    assert.equal(result.ok, false, `expected ${code}`);
    assert.equal(result.code, code);
  }
  assert.equal(calls.setBlock.length, 0);
  assert.equal(calls.save.length, 0);
});

test("fill blockMap cancellation and per-position failure roll back through the before snapshot", () => {
  let cancelled = false;
  const cancellable = createHarness({
    isBlockAvailable: (id) => id === "minecraft:stone" || id === "minecraft:dirt",
    engineOptions: { workSliceConfig: SINGLE_SLICE },
  });
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0, z: 0 } };
  const started = cancellable.engine.startFill(
    makeRequest({
      bounds,
      blockMap: { "0,0,0": "minecraft:dirt", "1,0,0": "minecraft:stone" },
      isCancelled: () => cancelled,
    }),
  );
  assert.equal(started.ok, true);
  cancellable.engine.runTick();
  assert.equal(cancellable.calls.setBlock.length, 1);
  cancelled = true;
  const cancelledTick = cancellable.engine.runTick();
  assert.equal(cancelledTick.outcome.ok, false);
  assert.equal(cancelledTick.outcome.status, "rolled_back");
  assert.equal(cancelledTick.outcome.code, "cancelled");

  const failing = createHarness({
    isBlockAvailable: (id) => id === "minecraft:stone" || id === "minecraft:dirt",
    engineOptions: { workSliceConfig: SINGLE_SLICE },
    setBlock: (dimensionId, position, blockId) =>
      blockId === "minecraft:dirt"
        ? { ok: false, code: "set_block_failed", message: "Simulated mixed fill failure" }
        : { ok: true, blockId },
  });
  const failingStarted = failing.engine.startFill(
    makeRequest({
      bounds,
      blockMap: { "0,0,0": "minecraft:dirt", "1,0,0": "minecraft:stone" },
    }),
  );
  assert.equal(failingStarted.ok, true);
  const failedTick = failing.engine.runTick();
  assert.equal(failedTick.outcome.ok, false);
  assert.equal(failedTick.outcome.status, "rolled_back");
  assert.match(failedTick.outcome.message, /Simulated mixed fill failure/);
  assert.equal(failing.calls.setBlock.length, 1);
});

test("fill blockMap cannot bypass feature or colour-critical gating", () => {
  const { engine, calls } = createHarness({
    isBlockAvailable: (id) => id === "minecraft:stone" || id === "minecraft:dirt",
  });
  const record = (id, colorStatus) => ({
    id,
    available: true,
    metadataVerified: true,
    colorStatus,
    capabilities: {},
  });
  const base = {
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0, z: 0 } },
    blockMap: { "0,0,0": "minecraft:dirt" },
    blockRecord: record("minecraft:stone", "color_verified"),
    feature: { colorCritical: true },
  };

  const missingRecords = engine.startFill(makeRequest(base));
  assert.equal(missingRecords.ok, false);
  assert.equal(missingRecords.code, "block_map_feature_unverified");

  const unverified = engine.startFill(
    makeRequest({
      ...base,
      blockRecords: { "minecraft:dirt": record("minecraft:dirt", "color_unverified") },
    }),
  );
  assert.equal(unverified.ok, false);
  assert.equal(unverified.code, "color_unverified");
  assert.match(unverified.message, /minecraft:dirt/);

  const verified = engine.startFill(
    makeRequest({
      ...base,
      blockRecords: { "minecraft:dirt": record("minecraft:dirt", "color_verified") },
    }),
  );
  assert.equal(verified.ok, true, `${verified.code} ${verified.message}`);
  const { outcome } = driveToOutcome(engine);
  assert.equal(outcome.ok, true);
  assert.deepEqual(
    calls.setBlock.map((call) => [positionKey(call.position), call.blockId]),
    [
      ["0,0,0", "minecraft:dirt"],
      ["1,0,0", "minecraft:stone"],
    ],
  );
});
