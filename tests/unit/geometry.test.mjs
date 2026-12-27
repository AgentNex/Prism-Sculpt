import test from "node:test";
import assert from "node:assert/strict";

import {
  CHUNK_SIZE,
  blockPositionsEqual,
  blockToChunkCoordinates,
  boundsIntersect,
  calculateBoundsVolume,
  clampBoundsToHeight,
  collectChunkKeys,
  containsBlockPosition,
  getChunkKey,
  intersectBounds,
  normalizeBlockBounds,
  normalizeBlockPosition,
  normalizeHeightRange,
} from "../../build/test/geometry/bounds.js";
import {
  DEFAULT_DISTANCE_LOCK,
  MAX_DISTANCE_LOCK,
  MIN_DISTANCE_LOCK,
  SelectionState,
  checkCornerReplacement,
  checkDistanceLock,
  clampDistanceLock,
  resolveCornerTargetFromHit,
  validateDistanceLock,
} from "../../build/test/core/selection.js";

test("bounds validate, normalize reversed negative corners, compute volume, and test containment", () => {
  const input = {
    min: { x: 5, y: -4, z: 9 },
    max: { x: -2, y: 3, z: 6 },
  };
  const bounds = normalizeBlockBounds(input);
  assert.equal(Object.isFrozen(bounds), true);
  assert.equal(Object.isFrozen(bounds.min), true);
  assert.equal(Object.isFrozen(bounds.max), true);
  assert.deepEqual(bounds, {
    min: { x: -2, y: -4, z: 6 },
    max: { x: 5, y: 3, z: 9 },
  });
  assert.deepEqual(input, {
    min: { x: 5, y: -4, z: 9 },
    max: { x: -2, y: 3, z: 6 },
  });
  assert.equal(calculateBoundsVolume(bounds), 8 * 8 * 4);
  assert.equal(containsBlockPosition(bounds, { x: -2, y: -4, z: 6 }), true);
  assert.equal(containsBlockPosition(bounds, { x: 5, y: 3, z: 9 }), true);
  assert.equal(containsBlockPosition(bounds, { x: 0, y: 0, z: 7 }), true);
  assert.equal(containsBlockPosition(bounds, { x: 0, y: 0, z: 5 }), false);
  assert.equal(containsBlockPosition(bounds, { x: 6, y: 0, z: 7 }), false);
  assert.equal(blockPositionsEqual({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 }), true);
  assert.equal(blockPositionsEqual({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 4 }), false);

  assert.throws(() => normalizeBlockPosition({ x: 0, y: 0, z: 1.5 }, "position"), /position\.z/);
  assert.throws(
    () => normalizeBlockPosition({ x: Number.NaN, y: 0, z: 0 }, "position"),
    /position\.x/,
  );
  assert.throws(() => normalizeBlockBounds(null), /bounds/i);
  assert.throws(
    () => normalizeBlockBounds({ min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0 } }),
    /bounds\.max\.z/,
  );
  assert.throws(
    () =>
      calculateBoundsVolume({
        min: { x: Number.MIN_SAFE_INTEGER, y: 0, z: 0 },
        max: { x: Number.MAX_SAFE_INTEGER, y: 0, z: 0 },
      }),
    /volume|safe/i,
  );
});

test("bounds intersect inclusively, including touching faces, and return normalized intersections", () => {
  const left = { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 4, z: 4 } };
  const touching = { min: { x: 4, y: 4, z: 4 }, max: { x: 8, y: 8, z: 8 } };
  const disjoint = { min: { x: 5, y: 0, z: 0 }, max: { x: 8, y: 4, z: 4 } };
  const reversed = { min: { x: 2, y: 2, z: 2 }, max: { x: -2, y: -2, z: -2 } };

  assert.equal(boundsIntersect(left, touching), true);
  assert.equal(boundsIntersect(left, disjoint), false);
  assert.equal(boundsIntersect(left, reversed), true);
  assert.deepEqual(intersectBounds(left, touching), {
    min: { x: 4, y: 4, z: 4 },
    max: { x: 4, y: 4, z: 4 },
  });
  assert.deepEqual(intersectBounds(left, reversed), {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 2, y: 2, z: 2 },
  });
  const intersection = intersectBounds(left, touching);
  assert.equal(Object.isFrozen(intersection), true);
  assert.equal(intersectBounds(left, disjoint), undefined);
  assert.throws(() => boundsIntersect(left, null), /bounds/i);
  assert.throws(() => intersectBounds({}, left), /bounds/i);
  assert.equal(boundsIntersect(left, disjoint), false);
});

test("height ranges validate and clamping handles boundaries, partial overlap, and no overlap", () => {
  const height = normalizeHeightRange({ min: -64, max: 319 });
  assert.equal(Object.isFrozen(height), true);
  assert.deepEqual(height, { min: -64, max: 319 });
  assert.deepEqual(normalizeHeightRange({ min: 10, max: 10 }), { min: 10, max: 10 });

  for (const invalid of [
    null,
    { min: 10 },
    { min: 10, max: 5 },
    { min: -64.5, max: 319 },
    { min: -64, max: Number.POSITIVE_INFINITY },
    { min: Number.NaN, max: 10 },
    { min: -64, max: "319" },
  ]) {
    assert.throws(() => normalizeHeightRange(invalid), /height|min|max|integer|finite/i);
  }

  const original = { min: { x: -2, y: -100, z: 3 }, max: { x: 2, y: 500, z: 9 } };
  const snapshot = structuredClone(original);
  const clamped = clampBoundsToHeight(original, height);
  assert.deepEqual(original, snapshot);
  assert.equal(Object.isFrozen(clamped), true);
  assert.deepEqual(clamped, {
    min: { x: -2, y: -64, z: 3 },
    max: { x: 2, y: 319, z: 9 },
  });

  assert.deepEqual(
    clampBoundsToHeight({ min: { x: 0, y: -64, z: 0 }, max: { x: 0, y: -64, z: 0 } }, height),
    { min: { x: 0, y: -64, z: 0 }, max: { x: 0, y: -64, z: 0 } },
  );
  assert.equal(
    clampBoundsToHeight({ min: { x: 0, y: -200, z: 0 }, max: { x: 1, y: -65, z: 1 } }, height),
    undefined,
  );
  assert.equal(
    clampBoundsToHeight({ min: { x: 0, y: 320, z: 0 }, max: { x: 1, y: 400, z: 1 } }, height),
    undefined,
  );
  assert.equal(
    clampBoundsToHeight(
      { min: { x: 0, y: 10, z: 0 }, max: { x: 1, y: 20, z: 1 } },
      { min: 30, max: 40 },
    ),
    undefined,
  );
  assert.deepEqual(
    clampBoundsToHeight(
      { min: { x: 3, y: 50, z: 4 }, max: { x: -1, y: 10, z: 9 } },
      { min: 20, max: 40 },
    ),
    { min: { x: -1, y: 20, z: 4 }, max: { x: 3, y: 40, z: 9 } },
  );
  assert.throws(() => clampBoundsToHeight(original, { min: 5, max: 1 }), /height|min|max/i);
  assert.throws(() => clampBoundsToHeight(null, height), /bounds/i);
});

test("chunk coordinate and key helpers are floor-based and deterministic for negative coordinates", () => {
  assert.equal(CHUNK_SIZE, 16);
  assert.deepEqual(blockToChunkCoordinates({ x: 0, z: 0 }), { x: 0, z: 0 });
  assert.deepEqual(blockToChunkCoordinates({ x: 15, z: 15 }), { x: 0, z: 0 });
  assert.deepEqual(blockToChunkCoordinates({ x: 16, z: 0 }), { x: 1, z: 0 });
  assert.deepEqual(blockToChunkCoordinates({ x: -1, z: -1 }), { x: -1, z: -1 });
  assert.deepEqual(blockToChunkCoordinates({ x: -16, z: -16 }), { x: -1, z: -1 });
  assert.deepEqual(blockToChunkCoordinates({ x: -17, z: 16 }), { x: -2, z: 1 });
  const chunk = blockToChunkCoordinates({ x: 17, z: -17 });
  assert.equal(Object.isFrozen(chunk), true);

  assert.equal(getChunkKey({ x: 0, z: 0 }), "0,0");
  assert.equal(getChunkKey({ x: 15, z: 15 }), "0,0");
  assert.equal(getChunkKey({ x: 16, z: -1 }), "1,-1");
  assert.equal(getChunkKey({ x: -17, z: 16 }), "-2,1");

  const keys = collectChunkKeys({
    min: { x: -17, y: -64, z: -1 },
    max: { x: 16, y: 100, z: 15 },
  });
  assert.equal(Object.isFrozen(keys), true);
  assert.deepEqual(keys, [
    "-2,-1",
    "-2,0",
    "-1,-1",
    "-1,0",
    "0,-1",
    "0,0",
    "1,-1",
    "1,0",
  ]);

  assert.throws(() => blockToChunkCoordinates(null), /position|chunk/i);
  assert.throws(() => blockToChunkCoordinates({ x: 0.5, z: 0 }), /x|integer|finite/i);
  assert.throws(() => blockToChunkCoordinates({ x: 0, z: Number.NaN }), /z|integer|finite/i);
  assert.throws(() => getChunkKey({ x: 0, z: 1.5 }), /z|integer|finite/i);
  assert.throws(() => collectChunkKeys(null), /bounds/i);
});

test("SelectionState tracks missing, incomplete, and complete selections with normalized bounds", () => {
  const selection = new SelectionState();
  assert.equal(selection.isEmpty(), true);
  assert.deepEqual(selection.getState(), {});
  assert.equal(selection.getBounds(), undefined);
  const missing = selection.getSelection();
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "missing_selection");
  assert.deepEqual(missing.missing, ["pos1", "pos2"]);
  assert.equal(Object.isFrozen(missing), true);
  assert.equal(Object.isFrozen(missing.missing), true);

  const setPos1 = selection.setCorner("pos1", { x: 4, y: 5, z: 6 });
  assert.equal(setPos1.ok, true);
  assert.equal(setPos1.corner, "pos1");
  assert.deepEqual(setPos1.position, { x: 4, y: 5, z: 6 });
  assert.equal(setPos1.replaced, false);
  assert.equal("previousPosition" in setPos1, false);
  assert.equal("notice" in setPos1, false);
  assert.equal(Object.isFrozen(setPos1), true);
  assert.equal(selection.isEmpty(), false);
  assert.deepEqual(selection.getCorner("pos1"), { x: 4, y: 5, z: 6 });
  assert.equal(selection.getCorner("pos2"), undefined);

  const incomplete = selection.getSelection();
  assert.equal(incomplete.ok, false);
  assert.equal(incomplete.code, "incomplete_selection");
  assert.deepEqual(incomplete.missing, ["pos2"]);
  assert.equal(selection.getBounds(), undefined);

  const setPos2 = selection.setCorner("pos2", { x: -1, y: 2, z: 8 });
  assert.equal(setPos2.ok, true);
  const state = selection.getState();
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.pos1), true);
  assert.deepEqual(state, {
    pos1: { x: 4, y: 5, z: 6 },
    pos2: { x: -1, y: 2, z: 8 },
  });

  const summary = selection.getSelection();
  assert.equal(summary.ok, true);
  assert.equal(Object.isFrozen(summary), true);
  assert.equal(Object.isFrozen(summary.bounds), true);
  assert.equal(Object.isFrozen(summary.size), true);
  assert.deepEqual(summary.bounds, {
    min: { x: -1, y: 2, z: 6 },
    max: { x: 4, y: 5, z: 8 },
  });
  assert.deepEqual(summary.pos1, { x: 4, y: 5, z: 6 });
  assert.deepEqual(summary.pos2, { x: -1, y: 2, z: 8 });
  assert.deepEqual(summary.size, { x: 6, y: 4, z: 3 });
  assert.equal(summary.volume, 72);
  assert.equal("dimensionId" in summary, false);
  assert.deepEqual(selection.getBounds(), summary.bounds);

  const cleared = selection.clear();
  assert.equal(cleared, undefined);
  assert.equal(selection.isEmpty(), true);
  assert.deepEqual(selection.getState(), {});
  assert.equal(selection.getSelection().code, "missing_selection");
  assert.equal(selection.getBounds(), undefined);
});

test("SelectionState handles invalid corners, positions, dimensions without crashing or mutating state", () => {
  const selection = new SelectionState();
  selection.setCorner("pos1", { x: 1, y: 2, z: 3 });
  const before = selection.getState();

  for (const invalidCorner of ["pos3", "", null, 7]) {
    const result = selection.setCorner(invalidCorner, { x: 0, y: 0, z: 0 });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_corner");
    assert.match(result.message, /corner|pos1|pos2/i);
  }
  for (const invalidPosition of [null, {}, { x: 0, y: 0, z: 1.5 }, { x: Number.NaN, y: 0, z: 0 }]) {
    const result = selection.setCorner("pos2", invalidPosition);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_position");
    assert.equal(result.message.length > 0, true);
  }
  for (const invalidDimension of ["", "   ", 42]) {
    const result = selection.setCorner("pos2", { x: 0, y: 0, z: 0 }, invalidDimension);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_dimension");
  }
  assert.deepEqual(selection.getState(), before);

  assert.throws(() => new SelectionState(42), TypeError);
  assert.throws(() => new SelectionState("   "), /dimension/i);
  assert.equal(new SelectionState("minecraft:overworld").getState().dimensionId, "minecraft:overworld");
});

test("setting a corner twice reports replacement, and replacement confirmation is inspectable", () => {
  const selection = new SelectionState();
  selection.setCorner("pos1", { x: 0, y: 0, z: 0 });
  const replaced = selection.setCorner("pos1", { x: 1, y: 1, z: 1 });
  assert.equal(replaced.ok, true);
  assert.equal(replaced.replaced, true);
  assert.deepEqual(replaced.previousPosition, { x: 0, y: 0, z: 0 });
  assert.equal("notice" in replaced, false);
  assert.deepEqual(selection.getCorner("pos1"), { x: 1, y: 1, z: 1 });

  const same = selection.setCorner("pos1", { x: 1, y: 1, z: 1 });
  assert.equal(same.ok, true);
  assert.equal(same.replaced, false);
  assert.equal("previousPosition" in same, false);

  const empty = new SelectionState();
  const noCurrent = checkCornerReplacement(empty.getState(), "pos2", { x: 2, y: 3, z: 4 });
  assert.equal(noCurrent.ok, true);
  assert.equal(noCurrent.requiresConfirmation, false);
  assert.equal(noCurrent.replacesExisting, false);
  assert.equal(noCurrent.samePosition, false);
  assert.equal("current" in noCurrent, false);
  assert.deepEqual(noCurrent.next, { x: 2, y: 3, z: 4 });
  assert.equal(Object.isFrozen(noCurrent), true);

  const existing = selection.getState();
  const conflicting = checkCornerReplacement(existing, "pos1", { x: 9, y: 9, z: 9 });
  assert.equal(conflicting.ok, true);
  assert.equal(conflicting.requiresConfirmation, true);
  assert.equal(conflicting.replacesExisting, true);
  assert.equal(conflicting.samePosition, false);
  assert.deepEqual(conflicting.current, { x: 1, y: 1, z: 1 });
  assert.deepEqual(conflicting.next, { x: 9, y: 9, z: 9 });

  const unchanged = checkCornerReplacement(existing, "pos1", { x: 1, y: 1, z: 1 });
  assert.equal(unchanged.ok, true);
  assert.equal(unchanged.requiresConfirmation, false);
  assert.equal(unchanged.replacesExisting, false);
  assert.equal(unchanged.samePosition, true);

  for (const invalid of ["bad", null]) {
    const cornerResult = checkCornerReplacement(existing, invalid, { x: 0, y: 0, z: 0 });
    assert.equal(cornerResult.ok, false);
    assert.equal(cornerResult.code, "invalid_corner");
  }
  const positionResult = checkCornerReplacement(existing, "pos1", { x: 0, y: 0, z: 1.5 });
  assert.equal(positionResult.ok, false);
  assert.equal(positionResult.code, "invalid_position");
});

test("dimension changes clear conflicting corners and return a structured notice", () => {
  const selection = new SelectionState("minecraft:overworld");
  selection.setCorner("pos1", { x: 0, y: 64, z: 0 });
  selection.setCorner("pos2", { x: 4, y: 68, z: 4 });
  assert.equal(selection.getState().dimensionId, "minecraft:overworld");

  const changed = selection.setCorner("pos1", { x: 10, y: 70, z: 10 }, "minecraft:nether");
  assert.equal(changed.ok, true);
  assert.equal(changed.replaced, false);
  assert.equal(changed.notice.code, "dimension_changed");
  assert.equal(changed.notice.previousDimensionId, "minecraft:overworld");
  assert.equal(changed.notice.dimensionId, "minecraft:nether");
  assert.deepEqual(changed.notice.clearedCorners, ["pos1", "pos2"]);
  assert.match(changed.notice.message, /dimension|overworld|nether|clear/i);
  assert.equal(Object.isFrozen(changed.notice), true);
  assert.equal(Object.isFrozen(changed.notice.clearedCorners), true);
  assert.equal(Object.isFrozen(changed.state), true);

  const state = selection.getState();
  assert.equal(state.dimensionId, "minecraft:nether");
  assert.deepEqual(state.pos1, { x: 10, y: 70, z: 10 });
  assert.equal("pos2" in state, false);
  const incomplete = selection.getSelection();
  assert.equal(incomplete.code, "incomplete_selection");
  assert.deepEqual(incomplete.missing, ["pos2"]);

  const sameDimension = selection.setCorner("pos2", { x: 12, y: 72, z: 12 }, "minecraft:nether");
  assert.equal(sameDimension.ok, true);
  assert.equal("notice" in sameDimension, false);
  const complete = selection.getSelection();
  assert.equal(complete.ok, true);
  assert.equal(complete.dimensionId, "minecraft:nether");
  assert.equal(complete.volume, 3 * 3 * 3);

  const preserved = selection.setCorner("pos2", { x: 13, y: 73, z: 13 });
  assert.equal(preserved.ok, true);
  assert.equal("notice" in preserved, false);
  assert.equal(selection.getState().dimensionId, "minecraft:nether");

  const noCorners = new SelectionState("minecraft:overworld");
  const switched = noCorners.setCorner("pos1", { x: 0, y: 0, z: 0 }, "minecraft:the_end");
  assert.equal(switched.ok, true);
  assert.equal(switched.notice.code, "dimension_changed");
  assert.deepEqual(switched.notice.clearedCorners, []);
  assert.match(switched.notice.message, /dimension|overworld|the_end/i);
  assert.equal(noCorners.getState().dimensionId, "minecraft:the_end");

  selection.clear();
  assert.equal("dimensionId" in selection.getState(), false);
});

test("resolveCornerTargetFromHit validates raycast hits, uses block location, and rejects beyond distance lock", () => {
  const hit = {
    ok: true,
    blockId: "minecraft:stone",
    location: { x: -2, y: 64, z: 3 },
    face: "up",
  };
  const resolved = resolveCornerTargetFromHit(hit);
  assert.equal(resolved.ok, true);
  assert.equal(resolved.maxDistance, DEFAULT_DISTANCE_LOCK);
  assert.equal(Object.isFrozen(resolved), true);
  assert.equal(Object.isFrozen(resolved.target), true);
  assert.equal(Object.isFrozen(resolved.target.location), true);
  assert.deepEqual(resolved.target, {
    blockId: "minecraft:stone",
    location: { x: -2, y: 64, z: 3 },
    face: "up",
  });
  assert.equal("distance" in resolved, false);

  const withDistance = resolveCornerTargetFromHit(
    { ...hit, distance: 3 },
    { maxDistance: 16 },
  );
  assert.equal(withDistance.ok, true);
  assert.equal(withDistance.maxDistance, 16);
  assert.equal(withDistance.distance, 3);

  const exactlyAtLock = resolveCornerTargetFromHit({ ...hit, distance: 8 });
  assert.equal(exactlyAtLock.ok, true);
  assert.equal(exactlyAtLock.distance, 8);

  const beyond = resolveCornerTargetFromHit({ ...hit, distance: 8.01 });
  assert.equal(beyond.ok, false);
  assert.equal(beyond.code, "beyond_distance_lock");
  assert.match(beyond.message, /distance|lock/i);

  const customLockBeyond = resolveCornerTargetFromHit(
    { ...hit, distance: 9 },
    { maxDistance: 8 },
  );
  assert.equal(customLockBeyond.ok, false);
  assert.equal(customLockBeyond.code, "beyond_distance_lock");

  const optionsDistance = resolveCornerTargetFromHit(
    { ...hit, distance: 2 },
    { distance: 9 },
  );
  assert.equal(optionsDistance.ok, false);
  assert.equal(optionsDistance.code, "beyond_distance_lock");

  const raycastFailure = resolveCornerTargetFromHit({
    ok: false,
    code: "no_hit",
    message: "No block within the selection distance lock",
  });
  assert.deepEqual(raycastFailure, {
    ok: false,
    code: "no_hit",
    message: "No block within the selection distance lock",
  });
  assert.equal(Object.isFrozen(raycastFailure), true);

  for (const invalidHit of [null, [], "hit", {}, { ok: "yes", blockId: "minecraft:stone", location: hit.location }]) {
    const result = resolveCornerTargetFromHit(invalidHit);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_hit");
  }
  for (const invalidHit of [
    { ok: true, blockId: "", location: hit.location },
    { ok: true, blockId: 4, location: hit.location },
    { ok: true, blockId: "minecraft:stone", location: hit.location, face: 3 },
  ]) {
    const result = resolveCornerTargetFromHit(invalidHit);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_hit");
  }
  for (const invalidLocation of [undefined, null, {}, { x: 0, y: 0.5, z: 0 }]) {
    const result = resolveCornerTargetFromHit({ ...hit, location: invalidLocation });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_hit_location");
  }
  for (const badDistance of [-1, Number.NaN, Number.POSITIVE_INFINITY, "4"]) {
    const result = resolveCornerTargetFromHit({ ...hit, distance: badDistance });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_distance");
  }
  for (const badLock of [0, 17, 1.5, Number.NaN]) {
    const result = resolveCornerTargetFromHit(hit, { maxDistance: badLock });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_distance_lock");
  }
  const badOptions = resolveCornerTargetFromHit(hit, null);
  assert.equal(badOptions.ok, false);
  assert.equal(badOptions.code, "invalid_options");
});

test("distance-lock validation, clamping, and rejection helpers enforce integer 1-16 with default 8", () => {
  assert.equal(DEFAULT_DISTANCE_LOCK, 8);
  assert.equal(MIN_DISTANCE_LOCK, 1);
  assert.equal(MAX_DISTANCE_LOCK, 16);

  assert.equal(validateDistanceLock(undefined), 8);
  assert.equal(validateDistanceLock(1), 1);
  assert.equal(validateDistanceLock(8), 8);
  assert.equal(validateDistanceLock(16), 16);
  for (const invalidType of ["8", null, {}]) {
    assert.throws(() => validateDistanceLock(invalidType), TypeError);
  }
  for (const invalidValue of [0, -1, 17, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => validateDistanceLock(invalidValue), RangeError);
  }

  assert.equal(clampDistanceLock(undefined), 8);
  assert.equal(clampDistanceLock(5), 5);
  assert.equal(clampDistanceLock(1), 1);
  assert.equal(clampDistanceLock(16), 16);
  assert.equal(clampDistanceLock(0), 1);
  assert.equal(clampDistanceLock(-99), 1);
  assert.equal(clampDistanceLock(17), 16);
  assert.equal(clampDistanceLock(999), 16);
  assert.equal(clampDistanceLock(8.6), 9);
  assert.equal(clampDistanceLock(1.2), 1);
  for (const invalidType of ["8", null, {}]) {
    assert.throws(() => clampDistanceLock(invalidType), TypeError);
  }
  for (const invalidValue of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => clampDistanceLock(invalidValue), RangeError);
  }

  assert.deepEqual(checkDistanceLock(4), {
    ok: true,
    distance: 4,
    maxDistance: 8,
  });
  assert.equal(Object.isFrozen(checkDistanceLock(4)), true);
  assert.deepEqual(checkDistanceLock(8, 8), { ok: true, distance: 8, maxDistance: 8 });
  assert.deepEqual(checkDistanceLock(12, 16), { ok: true, distance: 12, maxDistance: 16 });

  const beyond = checkDistanceLock(8.5, 8);
  assert.equal(beyond.ok, false);
  assert.equal(beyond.code, "beyond_distance_lock");
  assert.equal(beyond.distance, 8.5);
  assert.equal(beyond.maxDistance, 8);
  assert.match(beyond.message, /distance|lock/i);
  assert.equal(Object.isFrozen(beyond), true);

  for (const badDistance of [-1, Number.NaN, Number.POSITIVE_INFINITY, "3", null]) {
    const result = checkDistanceLock(badDistance);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_distance");
  }
  for (const badLock of [0, 17, 1.5, Number.NaN, "8"]) {
    const result = checkDistanceLock(2, badLock);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_distance_lock");
  }
  assert.equal(checkDistanceLock(0, 8).ok, true);
});
