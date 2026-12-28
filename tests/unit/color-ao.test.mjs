import test from "node:test";
import assert from "node:assert/strict";

import {
  AO_NEIGHBOR_OFFSETS,
  DEFAULT_AO_SETTINGS,
  computeAmbientOcclusion,
  mapInspectionToNeighborSample,
  shadeOklabLightness,
} from "../../build/test/color/ambientOcclusion.js";

function samples(...states) {
  return states.map((state, index) => ({
    offset: AO_NEIGHBOR_OFFSETS[index],
    state,
  }));
}

function solid(count, total = 6, fill = "air") {
  return Array.from({ length: total }, (_, index) => (index < count ? "solid" : fill));
}

test("ambient occlusion weights exclude unknown samples and never treat them as air", () => {
  assert.equal(AO_NEIGHBOR_OFFSETS.length, 6);
  assert.equal(Object.isFrozen(AO_NEIGHBOR_OFFSETS), true);
  for (const offset of AO_NEIGHBOR_OFFSETS) {
    assert.equal(Math.abs(offset.dx) + Math.abs(offset.dy) + Math.abs(offset.dz), 1);
    assert.ok(offset.weight > 0);
  }

  const allSolid = computeAmbientOcclusion(samples(...solid(6)));
  assert.equal(allSolid.valid, true);
  assert.equal(allSolid.occlusion, 1);
  assert.equal(allSolid.exposure, 0);
  assert.equal(allSolid.validWeight > 0, true);

  const allAir = computeAmbientOcclusion(samples(...solid(0)));
  assert.equal(allAir.valid, true);
  assert.equal(allAir.occlusion, 0);
  assert.equal(allAir.exposure, 0.8);

  const threeSolidThreeUnknown = computeAmbientOcclusion(samples(...solid(3, 6, "unknown")));
  assert.equal(threeSolidThreeUnknown.valid, true);
  assert.equal(threeSolidThreeUnknown.occlusion, 1);
  assert.equal(threeSolidThreeUnknown.validWeight, 3);
  assert.equal(threeSolidThreeUnknown.totalWeight, 6);

  const threeSolidThreeAir = computeAmbientOcclusion(samples(...solid(3, 6, "air")));
  assert.equal(threeSolidThreeAir.occlusion, 0.5);
  assert.ok(threeSolidThreeUnknown.occlusion > threeSolidThreeAir.occlusion);
  assert.ok(threeSolidThreeUnknown.exposure < threeSolidThreeAir.exposure);

  const allUnknown = computeAmbientOcclusion(samples(...solid(0, 6, "unknown")));
  assert.equal(allUnknown.valid, false);
  assert.equal(allUnknown.validWeight, 0);
  assert.equal(computeAmbientOcclusion([]).valid, false);

  // Invalid weights are excluded rather than counted as solid/air.
  const invalidWeight = computeAmbientOcclusion([
    { state: "solid", weight: 1 },
    { state: "solid", weight: Number.NaN },
    { state: "solid", weight: 0 },
    { state: "solid", weight: -1 },
    { state: "air", weight: 1 },
  ]);
  assert.equal(invalidWeight.occlusion, 0.5);
  assert.equal(invalidWeight.validWeight, 2);
});

test("AO lightness shading is monotonic in known solid neighbors and clamps to valid range", () => {
  assert.equal(DEFAULT_AO_SETTINGS.occlusionWeight > 0, true);
  assert.equal(DEFAULT_AO_SETTINGS.ridgeWeight > 0, true);
  assert.equal(DEFAULT_AO_SETTINGS.ridgeThreshold >= 0 && DEFAULT_AO_SETTINGS.ridgeThreshold <= 1, true);
  const lab = [0.5, 0.05, -0.03];
  const settings = { occlusionWeight: 0.2, ridgeWeight: 0.1, ridgeThreshold: 0.2 };
  const lightnesses = [];
  for (let solidCount = 0; solidCount <= 6; solidCount += 1) {
    const result = shadeOklabLightness(lab, samples(...solid(solidCount)), settings);
    assert.equal(result.ok, true);
    assert.equal(result.occlusion, solidCount / 6);
    assert.ok(result.oklab[0] >= 0 && result.oklab[0] <= 1);
    assert.deepEqual(result.oklab.slice(1), lab.slice(1));
    lightnesses.push(result.oklab[0]);
    if (solidCount > 0) {
      assert.ok(
        result.oklab[0] <= lightnesses[solidCount - 1] + 1e-12,
        `more solid neighbors must not brighten a crevice (step ${solidCount})`,
      );
    }
  }
  // With no solid neighbors the exposed ridge brightens by k_ridge * E.
  assert.ok(Math.abs(lightnesses[0] - (0.5 + 0.1 * 0.8)) < 1e-12);

  // Ridge brightening is optional: k_ridge=0 darkens only cues.
  const noRidge = shadeOklabLightness(lab, samples(...solid(0)), {
    occlusionWeight: 0.2,
    ridgeWeight: 0,
    ridgeThreshold: 0.2,
  });
  assert.equal(noRidge.ok, true);
  assert.equal(noRidge.oklab[0], 0.5);

  // More known solid neighbors vs treating the same samples as unknown:
  // unknown samples are preserved and never create false exposure.
  const withUnknown = shadeOklabLightness(lab, samples(...solid(2, 6, "unknown")), settings);
  const asAir = shadeOklabLightness(lab, samples(...solid(2, 6, "air")), settings);
  assert.equal(withUnknown.ok, true);
  assert.ok(withUnknown.oklab[0] < asAir.oklab[0]);

  const allUnknown = shadeOklabLightness(lab, samples(...solid(0, 6, "unknown")), settings);
  assert.equal(allUnknown.ok, true);
  assert.equal(allUnknown.preserved, true);
  assert.deepEqual(allUnknown.oklab, lab);
  assert.equal(allUnknown.occlusion, 0);

  // Clamping protects extreme albedo/settings.
  const clampedLow = shadeOklabLightness([0.02, 0, 0], samples(...solid(6)), settings);
  assert.equal(clampedLow.ok, true);
  assert.equal(clampedLow.oklab[0], 0);
  const clampedHigh = shadeOklabLightness([0.98, 0, 0], samples(...solid(0)), settings);
  assert.equal(clampedHigh.ok, true);
  assert.equal(clampedHigh.oklab[0], 1);

  // Invalid inputs fail safely.
  assert.equal(shadeOklabLightness([Number.NaN, 0, 0], [], settings).ok, false);
  assert.equal(shadeOklabLightness(lab, [], { ...settings, occlusionWeight: -1 }).ok, false);
  assert.equal(shadeOklabLightness(lab, [], { ...settings, ridgeThreshold: 2 }).ok, false);
  assert.equal(shadeOklabLightness(lab, [], { ...settings, ridgeWeight: Number.POSITIVE_INFINITY }).ok, false);
  assert.equal(
    shadeOklabLightness(lab, [{ state: "bogus" }], settings).ok,
    false,
  );
});

test("inspection mapping treats known air as air, non-liquid blocks as occupied, and uncertainty as unknown", () => {
  assert.equal(mapInspectionToNeighborSample({ status: "air" }), "air");
  assert.equal(
    mapInspectionToNeighborSample({ status: "block", typeId: "minecraft:stone", isAir: false, isLiquid: false }),
    "solid",
  );
  assert.equal(
    mapInspectionToNeighborSample({ status: "block", typeId: "minecraft:water", isAir: false, isLiquid: true }),
    "unknown",
  );
  assert.equal(mapInspectionToNeighborSample({ status: "outside_height" }), "unknown");
  assert.equal(
    mapInspectionToNeighborSample({ status: "unloaded_or_unknown", message: "unloaded" }),
    "unknown",
  );
  assert.equal(mapInspectionToNeighborSample(undefined), "unknown");
});
