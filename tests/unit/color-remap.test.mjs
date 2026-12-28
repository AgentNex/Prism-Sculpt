import test from "node:test";
import assert from "node:assert/strict";

import {
  NEUTRAL_HSV_ADJUSTMENT,
} from "../../build/test/color/hsv.js";
import {
  remapHsvToCandidates,
  remapVerifiedHsvCandidates,
} from "../../build/test/color/remap.js";
import { candidate } from "./color-test-helpers.mjs";

function remapCandidates() {
  return [
    candidate("minecraft:base", [0.5, 0, 0], 0.1, {
      color: { hsv: { h: 0, s: 1, v: 1 }, oklab: [0.627955, 0.224863, 0.125846] },
    }),
    candidate("minecraft:shifted", [0.6, -0.1, 0.08], 0.1, {
      color: { hsv: { h: 120, s: 1, v: 1 }, oklab: [0.6, -0.1, 0.08] },
    }),
    candidate("minecraft:other", [0.3, 0.02, 0.02], 0.1),
  ];
}

test("HSV remap validates inputs and reports nearest verified candidates", () => {
  const candidates = remapCandidates();
  const invalid = remapHsvToCandidates(candidates, {
    inputHsv: { h: Number.NaN, s: 1, v: 1 },
    adjustment: NEUTRAL_HSV_ADJUSTMENT,
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "invalid_hsv");
  const invalidAdjustment = remapHsvToCandidates(candidates, {
    inputHsv: { h: 0, s: 1, v: 1 },
    adjustment: { ...NEUTRAL_HSV_ADJUSTMENT, contrast: -1 },
  });
  assert.equal(invalidAdjustment.ok, false);
  assert.equal(invalidAdjustment.code, "invalid_adjustment");

  const neutral = remapHsvToCandidates(candidates, {
    inputHsv: { h: 0, s: 1, v: 1 },
    adjustment: NEUTRAL_HSV_ADJUSTMENT,
    targetVariance: 0.1,
    varianceWeight: 0,
  });
  assert.equal(neutral.ok, true);
  assert.equal(neutral.selected.id, "minecraft:base");
  assert.ok(neutral.selected.colorDistance < 1e-5);
  assert.equal(neutral.suggestions.length, 3);
  assert.equal(neutral.suggestions[0].id, "minecraft:base");
  assert.ok(neutral.suggestions.every((entry, index) => index === 0 || entry.score >= neutral.suggestions[index - 1].score));

  const shifted = remapHsvToCandidates(candidates, {
    inputHsv: { h: 0, s: 1, v: 1 },
    adjustment: { hueDelta: 120, saturationScale: 1, brightnessOffset: 0, contrast: 1 },
    targetVariance: 0.1,
    varianceWeight: 0,
    limit: 1,
  });
  assert.equal(shifted.ok, true);
  assert.equal(shifted.oklab[0] > 0.8, true);
  assert.equal(shifted.suggestions.length, 1);
  assert.equal(shifted.selected.id, shifted.suggestions[0].id);

  const empty = remapHsvToCandidates([], {
    inputHsv: { h: 0, s: 1, v: 1 },
    adjustment: NEUTRAL_HSV_ADJUSTMENT,
  });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "no_eligible_candidate");
  assert.throws(
    () =>
      remapHsvToCandidates(candidates, {
        inputHsv: { h: 0, s: 1, v: 1 },
        adjustment: NEUTRAL_HSV_ADJUSTMENT,
        targetVariance: 2,
      }),
    RangeError,
  );
});

test("verified-source remap uses the source record variance and rejects unverified sources", () => {
  const candidates = remapCandidates();
  const result = remapVerifiedHsvCandidates(candidates, "minecraft:base", {
    hueDelta: 0,
    saturationScale: 1,
    brightnessOffset: 0,
    contrast: 1,
  });
  assert.equal(result.ok, true);
  assert.equal(result.selected.id, "minecraft:base");

  const missing = remapVerifiedHsvCandidates(candidates, "custom:unverified", NEUTRAL_HSV_ADJUSTMENT);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "target_not_eligible");
  assert.match(missing.message, /custom:unverified/);
});
