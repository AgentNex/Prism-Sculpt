import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateBoundsVolume,
  containsBlockPosition,
  normalizeBlockBounds,
  normalizeBlockPosition,
} from "../../build/test/geometry/bounds.js";
import {
  iterateSlicePositions,
  iterateWorkBatches,
  sliceBounds,
} from "../../build/test/geometry/chunkSlicer.js";
import { DEFAULT_WORK_SLICE_CONFIG } from "../../build/test/core/config.js";

function config(x, y, z, maxBlocksPerTick = 256) {
  return { x, y, z, maxBlocksPerTick };
}

function key(position) {
  return `${position.x},${position.y},${position.z}`;
}

function expectedKeys(bounds) {
  const normalized = normalizeBlockBounds(bounds);
  const keys = [];
  for (let x = normalized.min.x; x <= normalized.max.x; x += 1) {
    for (let y = normalized.min.y; y <= normalized.max.y; y += 1) {
      for (let z = normalized.min.z; z <= normalized.max.z; z += 1) {
        keys.push(`${x},${y},${z}`);
      }
    }
  }
  return keys;
}

function assertExactCoverage(bounds, sliceConfig) {
  const normalized = normalizeBlockBounds(bounds);
  const slices = sliceBounds(bounds, sliceConfig);
  const seen = new Set();
  let totalPositions = 0;

  for (const slice of slices) {
    assert.equal(Object.isFrozen(slice), true);
    assert.equal(Object.isFrozen(slice.bounds), true);
    assert.equal(Object.isFrozen(slice.min), true);
    assert.equal(Object.isFrozen(slice.max), true);
    assert.equal(slice.volume, calculateBoundsVolume(slice.bounds));
    assert.deepEqual(slice.min, slice.bounds.min);
    assert.deepEqual(slice.max, slice.bounds.max);

    let sliceCount = 0;
    for (const position of iterateSlicePositions(slice)) {
      assert.equal(Object.isFrozen(position), true);
      assert.equal(containsBlockPosition(normalized, position), true);
      assert.equal(containsBlockPosition(slice.bounds, position), true);
      const positionKey = key(position);
      assert.equal(seen.has(positionKey), false, `duplicate coordinate ${positionKey}`);
      seen.add(positionKey);
      sliceCount += 1;
    }
    assert.equal(sliceCount, slice.volume);
    totalPositions += sliceCount;
  }

  const expected = expectedKeys(bounds);
  assert.equal(totalPositions, calculateBoundsVolume(normalized));
  assert.equal(seen.size, expected.length);
  for (const positionKey of expected) {
    assert.equal(seen.has(positionKey), true, `missing coordinate ${positionKey}`);
  }
  return slices;
}

test("bounds helpers normalize reversed corners, calculate volume, and test containment", () => {
  const input = {
    min: { x: 2, y: -3, z: 5 },
    max: { x: -1, y: 4, z: 7 },
  };
  const normalized = normalizeBlockBounds(input);
  assert.equal(Object.isFrozen(normalized), true);
  assert.equal(Object.isFrozen(normalized.min), true);
  assert.equal(Object.isFrozen(normalized.max), true);
  assert.deepEqual(normalized, {
    min: { x: -1, y: -3, z: 5 },
    max: { x: 2, y: 4, z: 7 },
  });
  assert.deepEqual(input, {
    min: { x: 2, y: -3, z: 5 },
    max: { x: -1, y: 4, z: 7 },
  });
  assert.equal(calculateBoundsVolume(normalized), 4 * 8 * 3);
  assert.equal(containsBlockPosition(normalized, { x: -1, y: -3, z: 5 }), true);
  assert.equal(containsBlockPosition(normalized, { x: 2, y: 4, z: 7 }), true);
  assert.equal(containsBlockPosition(normalized, { x: 0, y: 0, z: 6 }), true);
  assert.equal(containsBlockPosition(normalized, { x: 3, y: 0, z: 6 }), false);
  assert.equal(containsBlockPosition(normalized, { x: 0, y: 0, z: 8 }), false);
  assert.deepEqual(normalizeBlockPosition({ x: -1, y: 0, z: 9 }), { x: -1, y: 0, z: 9 });
});

test("sliceBounds uses the default 16x16x16 volume and marks partial edge slices", () => {
  const slices = assertExactCoverage(
    { min: { x: 0, y: 0, z: 0 }, max: { x: 16, y: 16, z: 16 } },
    DEFAULT_WORK_SLICE_CONFIG,
  );
  assert.equal(slices.length, 8);
  assert.equal(slices[0].volume, 4096);
  assert.equal(slices[0].isPartial, false);
  assert.deepEqual(slices.map((slice) => slice.volume), [
    4096, 256, 256, 16, 256, 16, 16, 1,
  ]);
  assert.equal(slices.filter((slice) => slice.isPartial).length, 7);
  assert.deepEqual(slices[0].min, { x: 0, y: 0, z: 0 });
  assert.deepEqual(slices[0].max, { x: 15, y: 15, z: 15 });
  assert.deepEqual(slices[7].min, { x: 16, y: 16, z: 16 });
  assert.deepEqual(slices[7].max, { x: 16, y: 16, z: 16 });
});

test("sliceBounds covers sizes 1, 2, 17, non-multiples, and negative origins exactly once", () => {
  const cases = [
    {
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      config: config(1, 1, 1, 1),
      expectedSlices: 1,
    },
    {
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
      config: config(2, 2, 2, 3),
      expectedSlices: 1,
    },
    {
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 16, y: 16, z: 16 } },
      config: config(16, 16, 16, 32),
      expectedSlices: 8,
    },
    {
      bounds: { min: { x: -3, y: -5, z: -2 }, max: { x: 1, y: 1, z: 6 } },
      config: config(2, 3, 4, 10),
      expectedSlices: 27,
    },
    {
      bounds: { min: { x: 80, y: 6, z: -7 }, max: { x: 83, y: 12, z: -3 } },
      config: config(3, 2, 2, 5),
      expectedSlices: 24,
    },
  ];

  for (const testCase of cases) {
    const slices = assertExactCoverage(testCase.bounds, testCase.config);
    assert.equal(slices.length, testCase.expectedSlices, JSON.stringify(testCase));
    for (const [index, slice] of slices.entries()) {
      assert.equal(slice.index, index);
      const expectedVolume = testCase.config.x * testCase.config.y * testCase.config.z;
      assert.equal(slice.isPartial, slice.volume < expectedVolume);
      const maxVolume = testCase.config.x * testCase.config.y * testCase.config.z;
      assert.equal(slice.volume <= maxVolume, true);
    }
  }
});

test("slice and position ordering is deterministic: x/y/z slice mins, then x/y/z positions", () => {
  const bounds = {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 3, y: 3, z: 2 },
  };
  const slices = sliceBounds(bounds, config(2, 2, 2, 8));
  assert.deepEqual(
    slices.map((slice) => [slice.min.x, slice.min.y, slice.min.z]),
    [
      [0, 0, 0],
      [0, 0, 2],
      [0, 2, 0],
      [0, 2, 2],
      [2, 0, 0],
      [2, 0, 2],
      [2, 2, 0],
      [2, 2, 2],
    ],
  );
  assert.deepEqual(
    slices.map((slice) => [slice.max.x, slice.max.y, slice.max.z]),
    [
      [1, 1, 1],
      [1, 1, 2],
      [1, 3, 1],
      [1, 3, 2],
      [3, 1, 1],
      [3, 1, 2],
      [3, 3, 1],
      [3, 3, 2],
    ],
  );
  const firstPositions = [...iterateSlicePositions(slices[0])].map(key);
  assert.deepEqual(firstPositions, [
    "0,0,0",
    "0,0,1",
    "0,1,0",
    "0,1,1",
    "1,0,0",
    "1,0,1",
    "1,1,0",
    "1,1,1",
  ]);
  assert.deepEqual(sliceBounds(bounds, config(2, 2, 2, 8)), slices);
});

test("sliceBounds normalizes reversed corners before slicing", () => {
  const forward = sliceBounds(
    { min: { x: -2, y: -1, z: 1 }, max: { x: 2, y: 2, z: 4 } },
    config(2, 2, 2, 8),
  );
  const reversed = sliceBounds(
    { min: { x: 2, y: 2, z: 4 }, max: { x: -2, y: -1, z: 1 } },
    config(2, 2, 2, 8),
  );
  assert.deepEqual(reversed, forward);
});

test("iterateWorkBatches bounds every batch by maxBlocksPerTick with no loss or duplication", () => {
  const bounds = { min: { x: -1, y: 0, z: 2 }, max: { x: 3, y: 4, z: 6 } };
  const sliceConfig = config(4, 4, 4, 10);
  const batches = [...iterateWorkBatches(bounds, sliceConfig)];
  const seen = new Set();
  let total = 0;
  let expectedBatchIndex = 0;

  for (const batch of batches) {
    assert.equal(Object.isFrozen(batch), true);
    assert.equal(Object.isFrozen(batch.positions), true);
    assert.equal(batch.index, expectedBatchIndex);
    expectedBatchIndex += 1;
    assert.equal(batch.count, batch.positions.length);
    assert.equal(batch.count > 0, true);
    assert.equal(batch.count <= sliceConfig.maxBlocksPerTick, true);
    assert.equal(typeof batch.sliceIndex, "number");

    for (const position of batch.positions) {
      assert.equal(Object.isFrozen(position), true);
      assert.equal(containsBlockPosition(bounds, position), true);
      const positionKey = key(position);
      assert.equal(seen.has(positionKey), false, `duplicate coordinate ${positionKey}`);
      seen.add(positionKey);
      total += 1;
    }
  }

  const expected = expectedKeys(bounds);
  assert.equal(total, expected.length);
  assert.equal(seen.size, expected.length);
  for (const positionKey of expected) {
    assert.equal(seen.has(positionKey), true, `missing coordinate ${positionKey}`);
  }
  assert.equal(batches.every((batch) => batch.sliceIndex >= 0), true);
});

test("iterateWorkBatches handles a maxBlocksPerTick larger than slice volume and a single batch", () => {
  const single = [
    ...iterateWorkBatches(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      config(16, 16, 16, 4096),
    ),
  ];
  assert.equal(single.length, 1);
  assert.deepEqual(single[0].positions, [{ x: 0, y: 0, z: 0 }]);
  assert.equal(single[0].sliceIndex, 0);

  const largeBudget = [
    ...iterateWorkBatches(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 3, z: 2 } },
      config(2, 2, 2, 5000),
    ),
  ];
  assert.equal(largeBudget.length, 8);
  assert.equal(largeBudget.every((batch) => batch.count <= 5000), true);
  assert.equal(
    largeBudget.reduce((sum, batch) => sum + batch.count, 0),
    4 * 4 * 3,
  );
});

test("sliceBounds and work batches reuse slices exactly for the same inputs", () => {
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 6, y: 5, z: 4 } };
  const sliceConfig = config(3, 3, 3, 7);
  const slices = sliceBounds(bounds, sliceConfig);
  const batches = [...iterateWorkBatches(bounds, sliceConfig)];
  for (const batch of batches) {
    assert.equal(batch.sliceIndex >= 0 && batch.sliceIndex < slices.length, true);
    for (const position of batch.positions) {
      assert.equal(containsBlockPosition(slices[batch.sliceIndex].bounds, position), true);
    }
  }
});

test("slice APIs reject invalid bounds, configs, and slice positions with descriptive errors", () => {
  const validBounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
  const validConfig = config(2, 2, 2, 4);

  assert.throws(() => sliceBounds(null, validConfig), /bounds/i);
  assert.throws(() => sliceBounds({}, validConfig), /bounds|min|max/i);
  assert.throws(
    () => sliceBounds({ min: { x: 0, y: 0, z: 0 }, max: { x: 1.5, y: 1, z: 1 } }, validConfig),
    /max\.x/,
  );
  assert.throws(
    () => sliceBounds({ min: { x: 0, y: Number.NaN, z: 0 }, max: { x: 1, y: 1, z: 1 } }, validConfig),
    /min\.y/,
  );
  assert.throws(
    () => normalizeBlockPosition({ x: 0, y: 0, z: Number.POSITIVE_INFINITY }, "position"),
    /position\.z|z/,
  );
  assert.throws(
    () =>
      normalizeBlockBounds({
        min: { x: 0, y: 0, z: 0 },
        max: { x: Number.MAX_SAFE_INTEGER + 1, y: 0, z: 0 },
      }),
    /max\.x|x/,
  );

  assert.throws(() => sliceBounds(validBounds, null), /config/i);
  assert.throws(() => sliceBounds(validBounds, "bad"), /config/i);
  assert.throws(() => sliceBounds(validBounds, config(0, 16, 16, 4)), /x/);
  assert.throws(() => sliceBounds(validBounds, config(17, 16, 16, 4)), /volume/i);
  assert.throws(() => sliceBounds(validBounds, config(2, 2, 2, 0)), /maxBlocksPerTick/);
  assert.throws(() => [...iterateWorkBatches(validBounds, config(2, 2, 2, 1.5))], /maxBlocksPerTick/);

  assert.throws(() => [...iterateSlicePositions(null)], /slice/i);
  assert.throws(() => [...iterateSlicePositions({})], /slice|bounds/i);
  assert.throws(
    () =>
      [...iterateSlicePositions({
        index: 0,
        bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1.5, y: 0, z: 0 } },
        min: { x: 0, y: 0, z: 0 },
        max: { x: 1.5, y: 0, z: 0 },
        volume: 2,
        isPartial: true,
      })],
    /max\.x/,
  );

  assert.throws(
    () =>
      calculateBoundsVolume({
        min: { x: Number.MIN_SAFE_INTEGER, y: Number.MIN_SAFE_INTEGER, z: Number.MIN_SAFE_INTEGER },
        max: { x: Number.MAX_SAFE_INTEGER, y: Number.MAX_SAFE_INTEGER, z: Number.MAX_SAFE_INTEGER },
      }),
    /volume|safe/i,
  );
  assert.throws(
    () =>
      [
        ...iterateWorkBatches(
          { min: { x: Number.MIN_SAFE_INTEGER, y: 0, z: 0 }, max: { x: Number.MAX_SAFE_INTEGER, y: 0, z: 0 } },
          validConfig,
        ),
      ],
    /volume|safe/i,
  );
});
