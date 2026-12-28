import test from "node:test";
import assert from "node:assert/strict";

import {
  bayerDither,
  bayerMatrix,
  bayerThreshold,
  selectDitheredGradientBlock,
  simplex3,
  simplexDither,
} from "../../build/test/color/dithering.js";
import { candidate } from "./color-test-helpers.mjs";

test("Bayer matrices contain each rank once, are periodic, bounded, and strength zero is identity", () => {
  for (const size of [2, 4, 8]) {
    const matrix = bayerMatrix(size);
    assert.equal(matrix.length, size);
    const ranks = matrix.flat().sort((a, b) => a - b);
    assert.deepEqual(
      ranks,
      Array.from({ length: size * size }, (_, index) => index),
    );
    for (const row of matrix) {
      assert.equal(Object.isFrozen(row), true);
    }
    assert.equal(Object.isFrozen(matrix), true);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const q = bayerThreshold(x, y, size);
        assert.ok(q > 0 && q < 1);
        assert.equal(bayerThreshold(x + size, y - size, size), q);
        assert.equal(bayerThreshold(x - 3 * size, y + 2 * size, size), q);
      }
    }
  }
  assert.throws(() => bayerMatrix(3), RangeError);
  assert.throws(() => bayerMatrix(0), RangeError);

  const probes = [
    [0, 0, 0.3],
    [0.5, 0.7, 0.1],
    [1, 0.5, 0.9],
  ];
  for (const [t, strength, x] of probes) {
    for (const y of [0, 1, 2, 3, -5]) {
      assert.equal(bayerDither(t, 0, x, y, 4), Math.min(1, Math.max(0, t)));
    }
  }
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      const value = bayerDither(0.5, 0.4, x, y, 4);
      assert.ok(value >= 0 && value <= 1);
    }
  }
  assert.notEqual(bayerDither(0.5, 0.4, 0, 0, 4), bayerDither(0.5, 0.4, 1, 0, 4));
  assert.throws(() => bayerDither(Number.NaN, 0.4, 0, 0), RangeError);
  assert.throws(() => bayerDither(0.5, -0.1, 0, 0), RangeError);
  assert.throws(() => bayerThreshold(0.5, 0, 4), RangeError);
});

test("3D Simplex noise is seeded, deterministic, normalized, and strength zero reproduces base coordinate", () => {
  const points = [
    [0, 0, 0],
    [0.1, 0.2, 0.3],
    [-1.25, 4.5, 2.75],
    [10.5, -3.25, 0.125],
  ];
  for (const [x, y, z] of points) {
    const first = simplex3(x, y, z, 1337);
    const second = simplex3(x, y, z, 1337);
    assert.equal(first, second);
    assert.ok(first >= -1 && first <= 1, `noise ${first} outside [-1,1]`);
    const other = simplex3(x, y, z, 4242);
    assert.ok(other >= -1 && other <= 1);
  }
  // Different seeds must not collapse to the same field.
  const seedSamples = points.map(([x, y, z]) => simplex3(x, y, z, 1337));
  const otherSeedSamples = points.map(([x, y, z]) => simplex3(x, y, z, 4242));
  assert.notDeepEqual(seedSamples, otherSeedSamples);

  for (const seed of [0, 1, 1337]) {
    for (const [x, y, z] of points) {
      const dithered = simplexDither(0.42, 0, x, y, z, { frequency: 0.25, seed });
      assert.equal(dithered, 0.42);
      const value = simplexDither(0.42, 0.5, x, y, z, { frequency: 0.25, seed });
      assert.ok(value >= 0 && value <= 1);
    }
  }
  assert.equal(
    simplexDither(0.42, 0.35, 1.5, -2.5, 3.5, { frequency: 0.2, seed: 99 }),
    simplexDither(0.42, 0.35, 1.5, -2.5, 3.5, { frequency: 0.2, seed: 99 }),
  );
  assert.equal(simplexDither(0.42, 0, 1, 2, 3, { frequency: 0 }), 0.42);
  assert.throws(() => simplex3(Number.NaN, 0, 0, 1), RangeError);
  assert.throws(() => simplex3(0, 0, 0, 1.5), RangeError);
  assert.throws(() => simplexDither(0.5, 0.2, 0, 0, 0, { frequency: -1 }), RangeError);
});

test("dithered gradient selection is deterministic per seed, bounded, and strength zero matches undithered selection", () => {
  const candidates = [
    candidate("minecraft:low", [0.2, 0, 0], 0.1),
    candidate("minecraft:mid_low", [0.35, 0, 0], 0.1),
    candidate("minecraft:mid", [0.5, 0, 0], 0.1),
    candidate("minecraft:mid_high", [0.65, 0, 0], 0.1),
    candidate("minecraft:high", [0.8, 0, 0], 0.1),
  ];
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 7, y: 3, z: 3 } };
  const requestBase = {
    stops: ["minecraft:low", "minecraft:high"],
    bounds,
    position: { x: 3, y: 1, z: 1 },
    mode: "3d",
    seed: 123,
    frequency: 0.4,
    bayerSize: 4,
    varianceWeight: 0,
  };
  for (const mode of ["linear", "radial", "3d"]) {
    const zero = selectDitheredGradientBlock(candidates, { ...requestBase, mode, strength: 0 });
    assert.equal(zero.ok, true);
    assert.equal(zero.baseT, zero.ditheredT);
    assert.ok(zero.ditheredT >= 0 && zero.ditheredT <= 1);
    const dithered = selectDitheredGradientBlock(candidates, { ...requestBase, mode, strength: 0.5 });
    assert.equal(dithered.ok, true);
    assert.ok(dithered.ditheredT >= 0 && dithered.ditheredT <= 1);
    assert.equal(
      dithered.id,
      selectDitheredGradientBlock(candidates, { ...requestBase, mode, strength: 0.5 }).id,
    );
  }
  // Linear mode should vary along x and radial should respond to distance from center.
  const linearLeft = selectDitheredGradientBlock(candidates, {
    ...requestBase,
    mode: "linear",
    position: { x: 0, y: 1, z: 1 },
    strength: 0,
  });
  const linearRight = selectDitheredGradientBlock(candidates, {
    ...requestBase,
    mode: "linear",
    position: { x: 7, y: 1, z: 1 },
    strength: 0,
  });
  assert.equal(linearLeft.baseT, 0);
  assert.equal(linearRight.baseT, 1);

  const badStops = selectDitheredGradientBlock(candidates, {
    ...requestBase,
    stops: ["minecraft:low", "custom:unknown"],
  });
  assert.equal(badStops.ok, false);
  assert.equal(badStops.code, "stop_not_eligible");
  const badBounds = selectDitheredGradientBlock(candidates, {
    ...requestBase,
    bounds: { min: { x: 2, y: 0, z: 0 }, max: { x: 1, y: 0, z: 0 } },
  });
  assert.equal(badBounds.ok, false);
  assert.equal(badBounds.code, "invalid_bounds");
  const badStrength = selectDitheredGradientBlock(candidates, { ...requestBase, strength: Number.NaN });
  assert.equal(badStrength.ok, false);
  assert.equal(badStrength.code, "invalid_strength");
});
