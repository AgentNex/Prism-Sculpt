import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateGradientTarget,
  generateGradientSuggestedPalette,
} from "../../build/test/color/gradient.js";
import { candidate, assertClose } from "./color-test-helpers.mjs";

function gradientCandidates() {
  return [
    candidate("minecraft:dark", [0.2, 0, 0], 0.1),
    candidate("minecraft:lower_mid", [0.35, 0, 0], 0.125),
    candidate("minecraft:middle", [0.5, 0, 0], 0.15),
    candidate("minecraft:upper_mid", [0.65, 0, 0], 0.175),
    candidate("minecraft:light", [0.8, 0, 0], 0.2),
  ];
}

test("Oklab gradient endpoints, N=1, validation, and 3-stop interpolation", () => {
  const candidates = gradientCandidates();

  const two = generateGradientSuggestedPalette(candidates, {
    stops: ["minecraft:dark", "minecraft:light"],
    steps: 2,
  });
  assert.equal(two.ok, true);
  assert.deepEqual(two.steps.map((step) => step.id), ["minecraft:dark", "minecraft:light"]);
  assert.equal(two.actualSteps, 2);
  assert.equal(two.requestedSteps, 2);
  assert.equal(two.shortage, undefined);

  const one = generateGradientSuggestedPalette(candidates, {
    stops: ["minecraft:dark", "minecraft:light"],
    steps: 1,
  });
  assert.equal(one.ok, true);
  assert.deepEqual(one.steps.map((step) => step.id), ["minecraft:dark"]);
  assert.equal(one.steps[0].targetLab[0], 0.2);

  const five = generateGradientSuggestedPalette(candidates, {
    stops: ["minecraft:dark", "minecraft:middle", "minecraft:light"],
    steps: 5,
  });
  assert.equal(five.ok, true);
  assert.deepEqual(
    five.steps.map((step) => step.id),
    ["minecraft:dark", "minecraft:lower_mid", "minecraft:middle", "minecraft:upper_mid", "minecraft:light"],
  );
  assert.deepEqual(five.steps[2].targetLab, [0.5, 0, 0]);
  assert.deepEqual(five.steps[2].targetVariance, 0.15);
  assert.ok(five.steps.every((step, index) => step.index === index));

  const threeStop = generateGradientSuggestedPalette(candidates, {
    stops: ["minecraft:dark", "minecraft:middle", "minecraft:light"],
    steps: 3,
  });
  assert.equal(threeStop.ok, true);
  assert.deepEqual(
    threeStop.steps.map((step) => step.id),
    ["minecraft:dark", "minecraft:middle", "minecraft:light"],
  );

  for (const badSteps of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const result = generateGradientSuggestedPalette(candidates, {
      stops: ["minecraft:dark", "minecraft:light"],
      steps: badSteps,
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_steps");
  }
  for (const badStops of [[], ["minecraft:dark"], ["a", "b", "c", "d"]]) {
    const result = generateGradientSuggestedPalette(candidates, { stops: badStops, steps: 3 });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_stops");
  }
  const unknownStop = generateGradientSuggestedPalette(candidates, {
    stops: ["minecraft:dark", "custom:unverified"],
    steps: 3,
  });
  assert.equal(unknownStop.ok, false);
  assert.equal(unknownStop.code, "stop_not_eligible");
  assert.match(unknownStop.message, /custom:unverified/);
  assert.throws(() => evaluateGradientTarget(candidates[0].color, candidates[1].color, Number.NaN), RangeError);
});

test("gradient interpolates in Oklab, not naive sRGB, and uses greedy unique selection with deterministic tie-breaks", () => {
  // Pure red -> pure green. The Oklab midpoint is a muted olive, while the
  // naive sRGB midpoint is bright yellow (0.5, 0.5, 0) with a different Oklab.
  const start = candidate("minecraft:red", [0.627955, 0.224863, 0.125846], 0.1, {
    color: { srgb: [255, 0, 0] },
  });
  const end = candidate("minecraft:green", [0.86644, -0.233888, 0.179498], 0.1, {
    color: { srgb: [0, 255, 0] },
  });
  const oklabMidpoint = candidate("minecraft:oklab_mid", [0.7471975, -0.0045125, 0.152672], 0.1);
  const rgbMidpoint = candidate("minecraft:rgb_mid", [0.771116, -0.043881, 0.154156], 0.1, {
    color: { srgb: [128, 128, 0] },
  });
  const result = generateGradientSuggestedPalette([start, end, oklabMidpoint, rgbMidpoint], {
    stops: ["minecraft:red", "minecraft:green"],
    steps: 3,
    varianceWeight: 0,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.steps.map((step) => step.id), [
    "minecraft:red",
    "minecraft:oklab_mid",
    "minecraft:green",
  ]);
  assert.ok(result.steps[1].colorDistance < 1e-6);

  // Identical candidates tie on score and resolve lexically, and no candidate repeats.
  const tieA = candidate("minecraft:a", [0.5, 0, 0], 0.1);
  const tieB = candidate("minecraft:b", [0.5, 0, 0], 0.1);
  const tied = generateGradientSuggestedPalette([tieB, tieA], {
    stops: ["minecraft:a", "minecraft:b"],
    steps: 2,
    varianceWeight: 0,
  });
  assert.equal(tied.ok, true);
  assert.deepEqual(tied.steps.map((step) => step.id), ["minecraft:a", "minecraft:b"]);
});

test("gradient shortage returns actual unique count with a clear warning and never duplicates", () => {
  const candidates = gradientCandidates();
  const result = generateGradientSuggestedPalette(candidates, {
    stops: ["minecraft:dark", "minecraft:light"],
    steps: 8,
  });
  assert.equal(result.ok, true);
  assert.equal(result.requestedSteps, 8);
  assert.equal(result.actualSteps, 5);
  assert.equal(result.shortage, 3);
  assert.equal(result.steps.length, 5);
  assert.equal(new Set(result.steps.map((step) => step.id)).size, 5);
  assert.match(result.warning, /shortage|only 5/i);
  assert.match(result.warning, /8/);
  // Endpoints remain included by sampling the actual count across the gradient.
  assert.equal(result.steps[0].id, "minecraft:dark");
  assert.equal(result.steps[4].id, "minecraft:light");

  const empty = generateGradientSuggestedPalette([], {
    stops: ["minecraft:dark", "minecraft:light"],
    steps: 3,
  });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "stop_not_eligible");
});

test("roughness penalty changes gradient candidate ranking predictably", () => {
  const start = candidate("minecraft:s", [0.2, 0, 0], 0.1);
  const end = candidate("minecraft:e", [0.8, 0, 0], 0.1);
  const roughCloser = candidate("minecraft:rough", [0.51, 0, 0], 0.95);
  const smoothFarther = candidate("minecraft:smooth", [0.62, 0, 0], 0.1);
  const lowPenalty = generateGradientSuggestedPalette([start, end, roughCloser, smoothFarther], {
    stops: ["minecraft:s", "minecraft:e"],
    steps: 3,
    varianceWeight: 0,
  });
  assert.equal(lowPenalty.ok, true);
  assert.equal(lowPenalty.steps[1].id, "minecraft:rough");
  const highPenalty = generateGradientSuggestedPalette([start, end, roughCloser, smoothFarther], {
    stops: ["minecraft:s", "minecraft:e"],
    steps: 3,
    varianceWeight: 2,
  });
  assert.equal(highPenalty.ok, true);
  assert.equal(highPenalty.steps[1].id, "minecraft:smooth");
  assert.equal(highPenalty.steps[1].varianceDifference, 0);
  assert.equal(highPenalty.steps[1].variancePenalty, 0);
  assertClose(highPenalty.steps[1].score, highPenalty.steps[1].colorDistance + highPenalty.steps[1].variancePenalty, 1e-12, "score decomposition");
});
