import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_MAX_BLOCKS_PER_TICK,
  DEFAULT_SLICE_SIZE,
  DEFAULT_WORK_SLICE_CONFIG,
  PRISMSCULPT_NAMESPACE,
  validateWorkSliceConfig,
} from "../../build/test/core/config.js";

test("exports the prismsculpt namespace", () => {
  assert.equal(PRISMSCULPT_NAMESPACE, "prismsculpt");
});

test("exports the Phase 1 default slice constants", () => {
  assert.equal(DEFAULT_SLICE_SIZE, 16);
  assert.equal(DEFAULT_MAX_BLOCKS_PER_TICK, 256);
  assert.deepEqual(DEFAULT_WORK_SLICE_CONFIG, {
    x: 16,
    y: 16,
    z: 16,
    maxBlocksPerTick: 256,
  });
  assert.equal(Object.isFrozen(DEFAULT_WORK_SLICE_CONFIG), true);
});

test("accepts the default config and returns a new frozen copy", () => {
  const result = validateWorkSliceConfig(DEFAULT_WORK_SLICE_CONFIG);
  assert.deepEqual(result, {
    x: 16,
    y: 16,
    z: 16,
    maxBlocksPerTick: 256,
  });
  assert.notEqual(result, DEFAULT_WORK_SLICE_CONFIG);
  assert.equal(Object.isFrozen(result), true);
  assert.throws(() => {
    result.x = 1;
  }, TypeError);
});

test("accepts a slice volume of exactly 4096", () => {
  const result = validateWorkSliceConfig({ x: 8, y: 16, z: 32, maxBlocksPerTick: 1 });
  assert.deepEqual(result, { x: 8, y: 16, z: 32, maxBlocksPerTick: 1 });
  assert.equal(Object.isFrozen(result), true);
});

test("does not mutate the input object", () => {
  const input = { x: 4, y: 5, z: 6, maxBlocksPerTick: 10 };
  const snapshot = { ...input };
  const result = validateWorkSliceConfig(input);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(result, snapshot);
  assert.notEqual(result, input);
});

test("rejects zero and negative dimensions", () => {
  assert.throws(
    () => validateWorkSliceConfig({ x: 0, y: 16, z: 16, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /x/.test(error.message),
  );
  assert.throws(
    () => validateWorkSliceConfig({ x: 16, y: -1, z: 16, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /y/.test(error.message),
  );
  assert.throws(
    () => validateWorkSliceConfig({ x: 16, y: 16, z: -4, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /z/.test(error.message),
  );
});

test("rejects non-integer dimensions", () => {
  assert.throws(
    () => validateWorkSliceConfig({ x: 1.5, y: 16, z: 16, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /x/.test(error.message),
  );
  assert.throws(
    () => validateWorkSliceConfig({ x: 16, y: Number.NaN, z: 16, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /y/.test(error.message),
  );
  assert.throws(
    () => validateWorkSliceConfig({ x: 16, y: 16, z: Number.POSITIVE_INFINITY, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /z/.test(error.message),
  );
});

test("rejects a slice volume above 4096", () => {
  assert.throws(
    () => validateWorkSliceConfig({ x: 17, y: 16, z: 16, maxBlocksPerTick: 256 }),
    (error) => error instanceof Error && /volume/i.test(error.message) && /4352/.test(error.message),
  );
});

test("rejects an invalid maxBlocksPerTick budget", () => {
  for (const badBudget of [0, -10, 1.5, Number.NaN]) {
    assert.throws(
      () => validateWorkSliceConfig({ x: 16, y: 16, z: 16, maxBlocksPerTick: badBudget }),
      (error) => error instanceof Error && /maxBlocksPerTick/.test(error.message),
    );
  }
});
