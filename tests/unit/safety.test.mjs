import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_MAX_EDIT_BLOCKS,
  DEFAULT_MAX_SNAPSHOT_AXIS,
  checkBlockForFeature,
  checkBoundsSafety,
  checkCancellation,
  checkChunkCoverage,
  checkChunkStatus,
  checkCreativePermission,
  checkDestructiveEdit,
  checkHeightSafety,
  checkSelection,
  validateBlockIdentifier,
} from "../../build/test/core/safety.js";
import { SelectionState } from "../../build/test/core/selection.js";
import { BlockRegistry } from "../../build/test/blocks/registry.js";

const LOADED_CHUNKS = Object.freeze({
  "0,0": "loaded",
});

test("creative permission accepts only the documented creative game mode gate", () => {
  assert.equal(DEFAULT_MAX_EDIT_BLOCKS, 4096);
  assert.equal(DEFAULT_MAX_SNAPSHOT_AXIS, 64);

  const allowed = checkCreativePermission("creative");
  assert.equal(allowed.ok, true);
  assert.equal(allowed.gameMode, "creative");
  assert.equal(Object.isFrozen(allowed), true);

  for (const mode of ["survival", "adventure", "spectator", "unknown", "Creative", "", null, undefined, 7]) {
    const denied = checkCreativePermission(mode);
    assert.equal(denied.ok, false);
    assert.equal(denied.code, "permission_denied");
    assert.match(denied.message, /creative/i);
    assert.equal(Object.isFrozen(denied), true);
  }
});

test("block identifiers are validated canonically and malformed IDs are rejected", () => {
  assert.deepEqual(validateBlockIdentifier("minecraft:stone"), {
    ok: true,
    id: "minecraft:stone",
  });
  assert.equal(Object.isFrozen(validateBlockIdentifier("minecraft:stone")), true);
  assert.deepEqual(validateBlockIdentifier("  Minecraft:Stone  "), {
    ok: true,
    id: "minecraft:stone",
  });
  assert.deepEqual(validateBlockIdentifier("prismsculpt:test_block.v1"), {
    ok: true,
    id: "prismsculpt:test_block.v1",
  });

  for (const invalid of [
    "",
    "   ",
    "stone",
    "minecraft:",
    ":stone",
    "minecraft:stone extra",
    "minecraft:stone!",
    "minecraft:stone:extra",
    "minecraft:Stone",
    null,
    undefined,
    42,
    {},
  ]) {
    const result = validateBlockIdentifier(invalid);
    if (invalid === "minecraft:Stone") {
      assert.equal(result.ok, true);
      assert.equal(result.id, "minecraft:stone");
      continue;
    }
    assert.equal(result.ok, false, `expected invalid id for ${String(invalid)}`);
    assert.equal(result.code, "invalid_block_id");
    assert.match(result.message, /block|identifier|canonical/i);
    assert.equal(Object.isFrozen(result), true);
  }
});

test("bounds safety normalizes corners, rejects invalid/overflow bounds, and enforces edit and axis caps", () => {
  const normalized = checkBoundsSafety({
    min: { x: 2, y: -4, z: 7 },
    max: { x: -1, y: 3, z: 5 },
  });
  assert.equal(normalized.ok, true);
  assert.equal(Object.isFrozen(normalized), true);
  assert.deepEqual(normalized.bounds, {
    min: { x: -1, y: -4, z: 5 },
    max: { x: 2, y: 3, z: 7 },
  });
  assert.equal(normalized.volume, 4 * 8 * 3);
  assert.deepEqual(normalized.size, { x: 4, y: 8, z: 3 });
  assert.deepEqual(normalized.limits, { maxBlocks: 4096, maxSnapshotAxis: 64 });

  const maxDefault = checkBoundsSafety({
    min: { x: 0, y: 0, z: 0 },
    max: { x: 15, y: 15, z: 15 },
  });
  assert.equal(maxDefault.ok, true);
  assert.equal(maxDefault.volume, 4096);

  const tooBig = checkBoundsSafety({
    min: { x: 0, y: 0, z: 0 },
    max: { x: 16, y: 15, z: 15 },
  });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.code, "edit_limit_exceeded");
  assert.match(tooBig.message, /4096|limit|large/i);

  const longAxis = checkBoundsSafety({
    min: { x: 0, y: 0, z: 0 },
    max: { x: 64, y: 0, z: 0 },
  });
  assert.equal(longAxis.ok, false);
  assert.equal(longAxis.code, "snapshot_axis_limit_exceeded");
  assert.match(longAxis.message, /64|axis|limit/i);

  const smallCap = checkBoundsSafety(
    { min: { x: 0, y: 0, z: 0 }, max: { x: 7, y: 7, z: 7 } },
    { maxBlocks: 512 },
  );
  assert.equal(smallCap.ok, true);
  assert.equal(smallCap.volume, 512);
  const overSmallCap = checkBoundsSafety(
    { min: { x: 0, y: 0, z: 0 }, max: { x: 8, y: 7, z: 7 } },
    { maxBlocks: 512 },
  );
  assert.equal(overSmallCap.ok, false);
  assert.equal(overSmallCap.code, "edit_limit_exceeded");
  assert.match(overSmallCap.message, /512/);

  const smallAxisCap = checkBoundsSafety(
    { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 0, z: 0 } },
    { maxSnapshotAxis: 4 },
  );
  assert.equal(smallAxisCap.ok, false);
  assert.equal(smallAxisCap.code, "snapshot_axis_limit_exceeded");

  for (const invalid of [
    null,
    undefined,
    {},
    { min: { x: 0, y: 0, z: 0 } },
    { min: { x: 0, y: 0, z: 0 }, max: { x: 0.5, y: 0, z: 0 } },
    { min: { x: Number.NaN, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
    { min: { x: Number.POSITIVE_INFINITY, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
    { min: { x: "0", y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
  ]) {
    const result = checkBoundsSafety(invalid);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_bounds");
    assert.match(result.message, /bounds|integer|finite/i);
  }

  const overflow = checkBoundsSafety({
    min: { x: Number.MIN_SAFE_INTEGER, y: 0, z: 0 },
    max: { x: Number.MAX_SAFE_INTEGER, y: 0, z: 0 },
  });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.code, "bounds_overflow");
  assert.match(overflow.message, /volume|safe|overflow/i);

  for (const badLimits of [
    null,
    "limits",
    { maxBlocks: 0 },
    { maxBlocks: -1 },
    { maxBlocks: 1.5 },
    { maxBlocks: 4097 },
    { maxBlocks: "512" },
    { maxSnapshotAxis: 0 },
    { maxSnapshotAxis: 65 },
    { maxSnapshotAxis: 3.5 },
  ]) {
    const result = checkBoundsSafety(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      badLimits,
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_limits");
  }
});

test("chunk status and per-chunk coverage reject unloaded and unknown data without treating it as air", () => {
  const loaded = checkChunkStatus("loaded");
  assert.equal(loaded.ok, true);
  assert.equal(loaded.status, "loaded");
  assert.equal(Object.isFrozen(loaded), true);

  const unloaded = checkChunkStatus("unloaded");
  assert.equal(unloaded.ok, false);
  assert.equal(unloaded.code, "chunks_unloaded");
  assert.match(unloaded.message, /unloaded|loaded/i);

  for (const unknownStatus of ["unknown", undefined, null, "air", 1]) {
    const unknown = checkChunkStatus(unknownStatus);
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, "chunks_unknown");
    assert.match(unknown.message, /unknown|chunk|loaded/i);
  }

  const bounds = {
    min: { x: -17, y: -64, z: -1 },
    max: { x: 16, y: 100, z: 15 },
  };
  const keys = [
    "-2,-1",
    "-2,0",
    "-1,-1",
    "-1,0",
    "0,-1",
    "0,0",
    "1,-1",
    "1,0",
  ];
  const allLoaded = Object.fromEntries(keys.map((key) => [key, "loaded"]));
  const covered = checkChunkCoverage(bounds, allLoaded);
  assert.equal(covered.ok, true);
  assert.deepEqual(covered.chunks, keys);
  assert.equal(Object.isFrozen(covered), true);
  assert.equal(Object.isFrozen(covered.chunks), true);

  const mapCovered = checkChunkCoverage(bounds, new Map(keys.map((key) => [key, "loaded"])));
  assert.equal(mapCovered.ok, true);
  assert.deepEqual(mapCovered.chunks, keys);

  const missingKey = { ...allLoaded };
  delete missingKey["1,0"];
  const missing = checkChunkCoverage(bounds, missingKey);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "chunks_unknown");
  assert.match(missing.message, /1,0|unknown|chunk/i);
  assert.equal(Object.isFrozen(missing), true);

  const withUnloaded = { ...allLoaded, "-1,0": "unloaded" };
  const unloadedCoverage = checkChunkCoverage(bounds, withUnloaded);
  assert.equal(unloadedCoverage.ok, false);
  assert.equal(unloadedCoverage.code, "chunks_unloaded");
  assert.match(unloadedCoverage.message, /-1,0|unloaded|chunk/i);

  const withUnknown = { ...allLoaded, "0,0": "unknown" };
  const unknownCoverage = checkChunkCoverage(bounds, withUnknown);
  assert.equal(unknownCoverage.ok, false);
  assert.equal(unknownCoverage.code, "chunks_unknown");
  assert.match(unknownCoverage.message, /0,0|unknown|chunk/i);

  const invalidStatusCoverage = { ...allLoaded, "0,0": "air" };
  assert.equal(checkChunkCoverage(bounds, invalidStatusCoverage).ok, false);
  assert.equal(checkChunkCoverage(bounds, invalidStatusCoverage).code, "invalid_chunk_data");

  for (const invalidData of [null, undefined, [], "loaded", 7]) {
    const result = checkChunkCoverage(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      invalidData,
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_chunk_data");
  }
  assert.equal(checkChunkCoverage(null, LOADED_CHUNKS).code, "invalid_bounds");
});

test("cancellation and missing or incomplete selection produce structured failures", () => {
  assert.equal(checkCancellation(undefined).ok, true);
  assert.equal(checkCancellation(false).ok, true);
  assert.equal(Object.isFrozen(checkCancellation(false)), true);

  const cancelled = checkCancellation(true);
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.code, "cancelled");
  assert.match(cancelled.message, /cancel/i);
  assert.equal(Object.isFrozen(cancelled), true);

  for (const badFlag of ["true", 1, null]) {
    const invalid = checkCancellation(badFlag);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, "invalid_cancellation_flag");
  }

  const selection = new SelectionState();

  const missing = checkSelection(selection.getSelection());
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "missing_selection");
  assert.match(missing.message, /selection|pos1|pos2/i);
  assert.equal(Object.isFrozen(missing), true);

  const alsoMissing = checkSelection(undefined);
  assert.equal(alsoMissing.ok, false);
  assert.equal(alsoMissing.code, "missing_selection");

  const invalid = checkSelection({ nonsense: true });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "invalid_selection");

  selection.setCorner("pos1", { x: 1, y: 2, z: 3 });
  const incomplete = checkSelection(selection.getSelection());
  assert.equal(incomplete.ok, false);
  assert.equal(incomplete.code, "incomplete_selection");
  assert.deepEqual(incomplete.missing, ["pos2"]);
  assert.match(incomplete.message, /pos2|selection/i);

  selection.setCorner("pos2", { x: -2, y: 5, z: 8 });
  const complete = checkSelection(selection.getSelection());
  assert.equal(complete.ok, true);
  assert.equal(Object.isFrozen(complete), true);
  assert.deepEqual(complete.bounds, {
    min: { x: -2, y: 2, z: 3 },
    max: { x: 1, y: 5, z: 8 },
  });
  assert.equal(complete.volume, 4 * 4 * 6);
});

test("height safety clamps partial overlap with explicit warning and rejects fully outside bounds", () => {
  const worldHeight = { min: -64, max: 319 };

  const inside = checkHeightSafety(
    { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 10, z: 2 } },
    worldHeight,
  );
  assert.equal(inside.ok, true);
  assert.equal(inside.clamped, false);
  assert.equal("warning" in inside, false);
  assert.equal(Object.isFrozen(inside), true);
  assert.deepEqual(inside.bounds, {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 2, y: 10, z: 2 },
  });
  assert.equal(inside.originalBounds.max.y, 10);

  const partial = checkHeightSafety(
    { min: { x: -2, y: -100, z: 3 }, max: { x: 2, y: 500, z: 9 } },
    worldHeight,
  );
  assert.equal(partial.ok, true);
  assert.equal(partial.clamped, true);
  assert.match(partial.warning, /height|clamp|y|-64|319/i);
  assert.deepEqual(partial.bounds, {
    min: { x: -2, y: -64, z: 3 },
    max: { x: 2, y: 319, z: 9 },
  });
  assert.deepEqual(partial.originalBounds, {
    min: { x: -2, y: -100, z: 3 },
    max: { x: 2, y: 500, z: 9 },
  });
  assert.equal(Object.isFrozen(partial.bounds), true);

  const partialLow = checkHeightSafety(
    { min: { x: 0, y: -70, z: 0 }, max: { x: 0, y: -64, z: 0 } },
    worldHeight,
  );
  assert.equal(partialLow.ok, true);
  assert.equal(partialLow.clamped, true);
  assert.equal(partialLow.bounds.min.y, -64);
  assert.equal(partialLow.bounds.max.y, -64);

  for (const outside of [
    { min: { x: 0, y: -200, z: 0 }, max: { x: 1, y: -65, z: 1 } },
    { min: { x: 0, y: 320, z: 0 }, max: { x: 1, y: 400, z: 1 } },
  ]) {
    const rejected = checkHeightSafety(outside, worldHeight);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, "outside_height");
    assert.match(rejected.message, /height|outside/i);
    assert.equal(Object.isFrozen(rejected), true);
  }

  for (const invalidHeight of [
    null,
    {},
    { min: 5, max: 1 },
    { min: -64.5, max: 319 },
    { min: -64, max: Number.POSITIVE_INFINITY },
    { min: Number.NaN, max: 10 },
  ]) {
    const result = checkHeightSafety(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
      invalidHeight,
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_height_range");
  }
  assert.equal(checkHeightSafety(null, worldHeight).code, "invalid_bounds");
});

test("block/feature capability checks reject unknown, unsupported, unavailable, and unverified colour records", () => {
  const registry = new BlockRegistry();
  const registered = registry.registerDescriptor({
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
  assert.equal(registered.ok, true);
  const stone = registered.record;

  const plain = registry.registerDescriptor({ id: "minecraft:dirt", source: "stable-api" });
  assert.equal(plain.ok, true);
  const unverified = plain.record;

  registry.applyDiscovery({
    descriptors: [
      { id: "minecraft:stone", source: "stable-api" },
      { id: "minecraft:dirt", source: "stable-api" },
    ],
    errors: [],
  });
  const absent = registry.getBlockRecord("minecraft:sand");
  assert.equal(absent, undefined);

  const noRecord = checkBlockForFeature(undefined, { capability: "full_cube" });
  assert.equal(noRecord.ok, false);
  assert.equal(noRecord.code, "not_registered");
  assert.equal(Object.isFrozen(noRecord), true);

  const noRequirements = checkBlockForFeature(stone);
  assert.equal(noRequirements.ok, true);
  assert.equal(noRequirements.id, "minecraft:stone");
  assert.equal(Object.isFrozen(noRequirements), true);

  const fullCube = checkBlockForFeature(stone, { capability: "full_cube" });
  assert.equal(fullCube.ok, true);
  assert.equal(fullCube.id, "minecraft:stone");
  assert.deepEqual(fullCube.capabilities, ["full_cube"]);

  const multiple = checkBlockForFeature(stone, {
    capabilities: ["full_cube", "safe_replace"],
  });
  assert.equal(multiple.ok, false);
  assert.equal(multiple.code, "unsupported_capability");
  assert.match(multiple.message, /safe_replace|support/i);

  const unknownCapability = checkBlockForFeature(stone, { capability: "laser" });
  assert.equal(unknownCapability.ok, false);
  assert.equal(unknownCapability.code, "unknown_capability");

  const unverifiedFullCube = checkBlockForFeature(unverified, { capability: "full_cube" });
  assert.equal(unverifiedFullCube.ok, false);
  assert.equal(unverifiedFullCube.code, "metadata_unverified");
  assert.match(unverifiedFullCube.message, /metadata|verified|full_cube/i);

  const missingCapabilityName = checkBlockForFeature(stone, { capability: 5 });
  assert.equal(missingCapabilityName.ok, false);
  assert.equal(missingCapabilityName.code, "invalid_requirements");

  const badRequirements = checkBlockForFeature(stone, null);
  assert.equal(badRequirements.ok, false);
  assert.equal(badRequirements.code, "invalid_requirements");

  const colourNotCritical = checkBlockForFeature(stone, { colorCritical: false });
  assert.equal(colourNotCritical.ok, true);

  const colourUnverified = checkBlockForFeature(stone, { colorCritical: true });
  assert.equal(colourUnverified.ok, false);
  assert.equal(colourUnverified.code, "color_unverified");
  assert.match(colourUnverified.message, /colour|color|unverified/i);

  const verifiedRegistry = new BlockRegistry({
    colorSource: {
      records: {},
      invalidRecordIds: [],
      get(id) {
        if (id !== "minecraft:stone") {
          return undefined;
        }
        return {
          id: "minecraft:stone",
          srgb: [125, 125, 125],
          hsv: { h: 0, s: 0, v: 0.49 },
          oklab: [0.55, 0, 0],
          variance: 0,
          flags: 1,
        };
      },
    },
  });
  const colourRegistered = verifiedRegistry.registerDescriptor({
    id: "minecraft:stone",
    source: "stable-api",
    metadata: {
      source: "stable_api_probe",
      solidity: "full_cube",
    },
  });
  assert.equal(colourRegistered.ok, true);
  const colourVerified = checkBlockForFeature(colourRegistered.record, {
    capability: "full_cube",
    colorCritical: true,
  });
  assert.equal(colourVerified.ok, true);
  assert.equal(colourVerified.id, "minecraft:stone");

  // Unavailable record must be rejected even when no capability is requested.
  registry.applyDiscovery({ descriptors: [], errors: [] });
  const unavailableRecord = registry.getBlockRecord("minecraft:stone");
  assert.equal(unavailableRecord.available, false);
  const unavailable = checkBlockForFeature(unavailableRecord);
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, "unavailable_block");
  assert.match(unavailable.message, /unavailable|stone/i);
});

test("checkDestructiveEdit composes permission, ID, height, bounds, chunk, cancellation, and capability guards", () => {
  const registry = new BlockRegistry();
  const registered = registry.registerDescriptor({
    id: "minecraft:stone",
    source: "stable-api",
    metadata: {
      source: "stable_api_probe",
      category: "full_solid",
      solidity: "full_cube",
      safeToReplace: true,
    },
  });
  assert.equal(registered.ok, true);
  const stone = registered.record;

  const heightRange = { min: -64, max: 319 };
  const baseRequest = {
    gameMode: "creative",
    blockId: "minecraft:stone",
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 3, z: 3 } },
    heightRange,
    chunkStatus: "loaded",
    cancelled: false,
    blockRecord: stone,
    feature: { capability: "full_cube" },
  };

  const ok = checkDestructiveEdit(baseRequest);
  assert.equal(ok.ok, true);
  assert.equal(Object.isFrozen(ok), true);
  assert.equal(ok.blockId, "minecraft:stone");
  assert.equal(ok.volume, 64);
  assert.equal(ok.heightClamped, false);
  assert.equal("warning" in ok, false);
  assert.deepEqual(ok.bounds, {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 3, y: 3, z: 3 },
  });

  const clamped = checkDestructiveEdit({
    ...baseRequest,
    bounds: { min: { x: 0, y: -100, z: 0 }, max: { x: 1, y: -1, z: 1 } },
  });
  assert.equal(clamped.ok, true);
  assert.equal(clamped.heightClamped, true);
  assert.match(clamped.warning, /height|clamp/i);
  assert.equal(clamped.bounds.min.y, -64);
  assert.equal(clamped.volume, 2 * 64 * 2);

  const withoutRecord = checkDestructiveEdit({ ...baseRequest, blockRecord: undefined, feature: undefined });
  assert.equal(withoutRecord.ok, true);

  const selection = new SelectionState("minecraft:overworld");
  const missingSelection = checkDestructiveEdit({
    ...baseRequest,
    selection: selection.getSelection(),
  });
  assert.equal(missingSelection.ok, false);
  assert.equal(missingSelection.code, "missing_selection");

  selection.setCorner("pos1", { x: 0, y: 0, z: 0 });
  const incompleteSelection = checkDestructiveEdit({
    ...baseRequest,
    selection: selection.getSelection(),
  });
  assert.equal(incompleteSelection.ok, false);
  assert.equal(incompleteSelection.code, "incomplete_selection");

  selection.setCorner("pos2", { x: 1, y: 1, z: 1 });
  const completeSelection = checkDestructiveEdit({
    ...baseRequest,
    selection: selection.getSelection(),
  });
  assert.equal(completeSelection.ok, true);

  const denials = [
    [{ ...baseRequest, gameMode: "survival" }, "permission_denied"],
    [{ ...baseRequest, gameMode: "spectator" }, "permission_denied"],
    [{ ...baseRequest, blockId: "stone" }, "invalid_block_id"],
    [{ ...baseRequest, heightRange: null }, "invalid_height_range"],
    [{ ...baseRequest, bounds: { min: { x: 0, y: 500, z: 0 }, max: { x: 1, y: 600, z: 1 } } }, "outside_height"],
    [{ ...baseRequest, bounds: null }, "invalid_bounds"],
    [{ ...baseRequest, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 16, y: 15, z: 15 } } }, "edit_limit_exceeded"],
    [{ ...baseRequest, bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 64, y: 0, z: 0 } } }, "snapshot_axis_limit_exceeded"],
    [{ ...baseRequest, limits: { maxBlocks: 32 } }, "edit_limit_exceeded"],
    [{ ...baseRequest, cancelled: true }, "cancelled"],
    [{ ...baseRequest, chunkStatus: "unloaded" }, "chunks_unloaded"],
    [{ ...baseRequest, chunkStatus: "unknown" }, "chunks_unknown"],
    [{ ...baseRequest, blockRecord: undefined, feature: { capability: "full_cube" } }, "not_registered"],
    [{ ...baseRequest, feature: { capability: "safe_replace", colorCritical: true } }, "color_unverified"],
    [{ ...baseRequest, feature: { capability: "laser" } }, "unknown_capability"],
  ];
  for (const [request, expectedCode] of denials) {
    const denied = checkDestructiveEdit(request);
    assert.equal(denied.ok, false, `expected failure for ${expectedCode}`);
    assert.equal(denied.code, expectedCode);
    assert.equal(denied.message.length > 0, true);
    assert.equal(Object.isFrozen(denied), true);
  }

  const missingChunk = checkDestructiveEdit({
    ...baseRequest,
    chunkStatus: undefined,
    chunkData: undefined,
  });
  assert.equal(missingChunk.ok, false);
  assert.equal(missingChunk.code, "missing_chunk_status");
  assert.match(missingChunk.message, /chunk|loaded/i);

  const coverage = checkDestructiveEdit({
    ...baseRequest,
    chunkStatus: undefined,
    chunkData: { "0,0": "loaded" },
  });
  assert.equal(coverage.ok, true);

  const badRequest = checkDestructiveEdit(null);
  assert.equal(badRequest.ok, false);
  assert.equal(badRequest.code, "invalid_request");
});
