import test from "node:test";
import assert from "node:assert/strict";

import {
  createVerifiedColorSource,
} from "../../build/test/blocks/types.js";
import { BlockLibrary } from "../../build/test/blocks/library.js";
import {
  filterShapeLockCandidates,
  resolveShapeLockSelection,
} from "../../build/test/color/shapeLock.js";
import { colorRecord, descriptor, providerFor } from "./color-test-helpers.mjs";

function shapeMetadata(overrides = {}) {
  return {
    source: "trusted_bundled_metadata",
    verifiedAtApiVersion: "2.0.0",
    solidity: "partial",
    ...overrides,
  };
}

function makeLibrary() {
  const source = createVerifiedColorSource([
    colorRecord("minecraft:oak_stairs", { familyKey: "stairs", stateKeys: ["facing", "half"] }),
    colorRecord("minecraft:spruce_stairs", { familyKey: "stairs", stateKeys: ["facing", "half"] }),
    colorRecord("minecraft:oak_slab", { familyKey: "slab", stateKeys: ["vertical_half"] }),
  ]);
  const library = new BlockLibrary({
    provider: providerFor([
      descriptor(
        "minecraft:oak_stairs",
        shapeMetadata({ familyKey: "stairs", stateKeys: ["facing", "half"], category: "stairs_slabs" }),
      ),
      descriptor(
        "minecraft:spruce_stairs",
        shapeMetadata({ familyKey: "stairs", stateKeys: ["facing", "half"], category: "stairs_slabs" }),
      ),
      descriptor(
        "minecraft:oak_slab",
        shapeMetadata({ familyKey: "slab", stateKeys: ["vertical_half"], category: "stairs_slabs" }),
      ),
      descriptor("custom:new_stairs", shapeMetadata({ familyKey: "stairs", stateKeys: ["facing", "half"] })),
      descriptor("custom:unverified_plain"),
    ]),
    colorSource: source,
  });
  library.startDiscovery();
  library.runDiscoveryToCompletion();
  return library;
}

test("Shape Lock filters to color-verified candidates with matching verified family and state keys", () => {
  const library = makeLibrary();
  const candidates = library.getColorCandidates();
  assert.deepEqual(candidates.map((entry) => entry.id), [
    "minecraft:oak_slab",
    "minecraft:oak_stairs",
    "minecraft:spruce_stairs",
  ]);

  const filtered = filterShapeLockCandidates(library, "minecraft:oak_stairs", candidates);
  assert.equal(filtered.ok, true);
  assert.equal(filtered.fromId, "minecraft:oak_stairs");
  assert.equal(filtered.familyKey, "stairs");
  assert.deepEqual(filtered.candidates.map((entry) => entry.id), ["minecraft:spruce_stairs"]);

  // A same-family candidate without a verified colour record is not present in candidates.
  assert.equal(filtered.candidates.some((entry) => entry.id === "custom:new_stairs"), false);

  const noFamilyMatch = filterShapeLockCandidates(library, "minecraft:oak_slab", candidates);
  assert.equal(noFamilyMatch.ok, false);
  assert.equal(noFamilyMatch.code, "no_compatible_candidate");
  assert.match(noFamilyMatch.message, /no compatible|compatible candidate/i);

  const unverifiedFrom = filterShapeLockCandidates(library, "custom:unverified_plain", candidates);
  assert.equal(unverifiedFrom.ok, false);
  assert.equal(unverifiedFrom.code, "metadata_unverified");
  const missingFrom = filterShapeLockCandidates(library, "custom:missing", candidates);
  assert.equal(missingFrom.ok, false);
  assert.equal(missingFrom.code, "not_found");

  // Selection resolution preserves the original selection when no candidate exists.
  const preservation = resolveShapeLockSelection(library, "minecraft:oak_slab", candidates, {
    blockId: "minecraft:oak_slab",
    states: { vertical_half: "bottom" },
  });
  assert.equal(preservation.ok, false);
  assert.equal(preservation.preserveOriginal, true);
  assert.equal(preservation.original.blockId, "minecraft:oak_slab");

  const resolved = resolveShapeLockSelection(library, "minecraft:oak_stairs", candidates, {
    blockId: "minecraft:oak_stairs",
    states: { facing: "north", half: "top" },
  });
  assert.equal(resolved.ok, true);
  assert.deepEqual(resolved.candidates.map((entry) => entry.id), ["minecraft:spruce_stairs"]);
  assert.deepEqual(resolved.states, { facing: "north", half: "top" });
  assert.equal(resolved.states !== undefined, true);
});
