import test from "node:test";
import assert from "node:assert/strict";

import { buildGradientFillPlan } from "../../build/test/ui/colorWorkflows.js";
import { candidate } from "./color-test-helpers.mjs";

const CANDIDATES = [
  candidate("minecraft:a", [0.2, 0, 0], 0.1),
  candidate("minecraft:b", [0.35, 0, 0], 0.1),
  candidate("minecraft:c", [0.5, 0, 0], 0.1),
  candidate("minecraft:d", [0.65, 0, 0], 0.1),
  candidate("minecraft:e", [0.8, 0, 0], 0.1),
];

test("gradient fills distribute along the longest selection axis", () => {
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 0, z: 9 } };
  const plan = buildGradientFillPlan(CANDIDATES, bounds, {
    stops: ["minecraft:a", "minecraft:e"],
    steps: 5,
  });
  assert.equal(plan.ok, true, plan.message);
  assert.equal(Object.keys(plan.blockMap).length, 30);
  // z is the longest axis: every x at the same z shares one step.
  for (let z = 0; z <= 9; z += 1) {
    const atZ = [0, 1, 2].map((x) => plan.blockMap[`${x},0,${z}`]);
    assert.equal(new Set(atZ).size, 1);
  }
  assert.equal(plan.blockMap["2,0,0"], "minecraft:a");
  assert.equal(plan.blockMap["2,0,9"], "minecraft:e");
  assert.notEqual(plan.blockMap["0,0,0"], plan.blockMap["0,0,5"]);

  const tooLarge = buildGradientFillPlan(CANDIDATES, bounds, {
    stops: ["minecraft:a", "minecraft:e"],
    steps: 3,
    maxPositions: 10,
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.code, "selection_too_large");
});
