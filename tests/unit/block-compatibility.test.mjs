import test from "node:test";
import assert from "node:assert/strict";

import {
  classifyBlock,
  isBlockCategory,
} from "../../build/test/blocks/classification.js";
import {
  deriveCapabilities,
  checkCapability,
  checkShapeLockCompatibility,
  isColorCriticalEligible,
} from "../../build/test/blocks/compatibility.js";
import {
  createVerifiedColorSource,
  validateVerifiedColorRecord,
} from "../../build/test/blocks/types.js";
import {
  BlockRegistry,
} from "../../build/test/blocks/registry.js";
import {
  BlockLibrary,
} from "../../build/test/blocks/library.js";

function descriptor(id, metadata) {
  if (metadata === undefined) {
    return { id, source: "stable-api" };
  }
  return { id, source: "stable-api", metadata };
}

function metadata(overrides = {}) {
  return {
    source: "stable_api_probe",
    verifiedAtApiVersion: "2.0.0",
    ...overrides,
  };
}

function colorRecord(id, overrides = {}) {
  return {
    id,
    srgb: [100, 150, 200],
    hsv: { h: 210, s: 0.5, v: 200 / 255 },
    oklab: [0.65, -0.03, -0.08],
    variance: 0.15,
    flags: 3,
    ...overrides,
  };
}

function opaqueProvider(descriptors) {
  return {
    calls: 0,
    enumerate() {
      this.calls += 1;
      return { descriptors, errors: [] };
    },
  };
}

test("classifyBlock is conservative and explicit unknown is preserved", () => {
  assert.equal(isBlockCategory("full_solid"), true);
  assert.equal(isBlockCategory("unknown"), true);
  assert.equal(isBlockCategory("cube_guess"), false);
  assert.equal(classifyBlock(undefined), "unknown");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata" }), "unknown");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", category: "full_solid" }), "full_solid");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", solidity: "full_cube" }), "full_solid");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", solidity: "partial" }), "unknown");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", gravityAffected: true }), "gravity_affected");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", liquidRelated: true }), "liquid_related");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", interactive: true }), "interactive");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", category: "not_a_category" }), "unknown");
  assert.equal(classifyBlock({ source: "trusted_bundled_metadata", category: "unknown", solidity: "full_cube" }), "unknown");
});

test("deriveCapabilities derives statuses only from explicit verified fields", () => {
  const unknown = deriveCapabilities(undefined);
  assert.deepEqual(unknown, {
    full_cube: "unknown",
    safe_replace: "unknown",
    shape_lock: "unknown",
    gravity_affected: "unknown",
    interactive: "unknown",
    liquid_related: "unknown",
  });
  assert.equal(Object.isFrozen(unknown), true);

  const stairs = deriveCapabilities(
    metadata({ solidity: "partial", safeToReplace: false, gravityAffected: true }),
  );
  assert.equal(stairs.full_cube, "unsupported");
  assert.equal(stairs.safe_replace, "unsupported");
  assert.equal(stairs.shape_lock, "unknown");
  assert.equal(stairs.gravity_affected, "verified");
  assert.equal(stairs.interactive, "unknown");
  assert.equal(stairs.liquid_related, "unknown");

  const cube = deriveCapabilities(
    metadata({
      solidity: "full_cube",
      safeToReplace: true,
      familyKey: "cube_family",
      stateKeys: ["axis"],
      interactive: false,
    }),
  );
  assert.equal(cube.full_cube, "verified");
  assert.equal(cube.safe_replace, "verified");
  assert.equal(cube.shape_lock, "verified");
  assert.equal(cube.interactive, "unsupported");
  assert.equal(Object.isFrozen(cube), true);

  const emptyFamily = deriveCapabilities(metadata({ familyKey: "", stateKeys: [] }));
  assert.equal(emptyFamily.shape_lock, "unknown");
  const noStateKeys = deriveCapabilities(metadata({ familyKey: "some_family" }));
  assert.equal(noStateKeys.shape_lock, "unknown");
});

test("capability checks gate features and expose actionable failure codes", () => {
  const library = new BlockLibrary();
  library.registry.applyDiscovery({
    descriptors: [
      descriptor(
        "minecraft:stone",
        metadata({ solidity: "full_cube", safeToReplace: true, familyKey: "cube", stateKeys: ["axis"] }),
      ),
      descriptor(
        "minecraft:oak_stairs",
        metadata({ solidity: "partial", safeToReplace: false, familyKey: "stairs", stateKeys: ["facing", "half"] }),
      ),
      descriptor("custom:glowblock"),
    ],
    errors: [],
  });
  const stone = library.registry.getBlockRecord("minecraft:stone");
  const stairs = library.registry.getBlockRecord("minecraft:oak_stairs");
  const glow = library.registry.getBlockRecord("custom:glowblock");

  assert.deepEqual(checkCapability(stone, "full_cube"), {
    ok: true,
    capability: "full_cube",
    status: "verified",
  });
  assert.equal(checkCapability(stone, "safe_replace").ok, true);
  const stairsFull = checkCapability(stairs, "full_cube");
  assert.equal(stairsFull.ok, false);
  assert.equal(stairsFull.code, "unsupported_capability");
  assert.match(stairsFull.message, /full_cube/);
  const stairsSafe = checkCapability(stairs, "safe_replace");
  assert.equal(stairsSafe.ok, false);
  assert.equal(stairsSafe.code, "unsupported_capability");
  const unknownCapability = checkCapability(stone, "teleport_blocks");
  assert.equal(unknownCapability.code, "unknown_capability");
  const glowCheck = checkCapability(glow, "safe_replace");
  assert.equal(glowCheck.code, "metadata_unverified");
  assert.equal(library.checkCapability("custom:glowblock", "full_cube").code, "metadata_unverified");
  assert.equal(library.checkCapability("minecraft:stone", "full_cube").ok, true);
  assert.equal(library.checkCapability("minecraft:missing", "full_cube").code, "unknown_id");

  library.registry.applyDiscovery({
    descriptors: [descriptor("minecraft:stone")],
    errors: [],
  });
  const unavailableStairs = library.registry.getBlockRecord("minecraft:oak_stairs");
  const unavailableCheck = checkCapability(unavailableStairs, "shape_lock");
  assert.equal(unavailableCheck.code, "unavailable_block");
  assert.equal(library.checkCapability("minecraft:oak_stairs", "full_cube").ok, false);

  assert.deepEqual(
    library.registry.getCatalogue().map((entry) => entry.id),
    ["minecraft:stone"],
    "unavailable blocks leave the default catalogue",
  );
  const catalogue = library.registry.getCatalogue({ includeUnavailable: true });
  assert.equal(catalogue.some((entry) => entry.id === "custom:glowblock"), true);
});

test("Shape Lock requires available metadata-verified matching families and state keys", () => {
  const library = new BlockLibrary();
  library.registry.applyDiscovery({
    descriptors: [
      descriptor(
        "minecraft:oak_stairs",
        metadata({ familyKey: "stairs_family", stateKeys: ["facing", "half"] }),
      ),
      descriptor(
        "minecraft:oak_slab",
        metadata({ familyKey: "stairs_family", stateKeys: ["half", "facing"] }),
      ),
      descriptor(
        "minecraft:stone_stairs",
        metadata({ familyKey: "stone_family", stateKeys: ["facing", "half"] }),
      ),
      descriptor(
        "minecraft:spruce_stairs",
        metadata({ familyKey: "stairs_family", stateKeys: ["facing"] }),
      ),
      descriptor("minecraft:glass"),
      descriptor("minecraft:no_states", metadata({ familyKey: "stairs_family" })),
    ],
    errors: [],
  });
  const ok = library.checkShapeLock("minecraft:oak_stairs", "minecraft:oak_slab");
  assert.deepEqual(ok, {
    ok: true,
    fromId: "minecraft:oak_stairs",
    toId: "minecraft:oak_slab",
    familyKey: "stairs_family",
  });
  const family = library.checkShapeLock("minecraft:oak_stairs", "minecraft:stone_stairs");
  assert.equal(family.ok, false);
  assert.equal(family.code, "family_mismatch");
  const states = library.checkShapeLock("minecraft:oak_stairs", "minecraft:spruce_stairs");
  assert.equal(states.ok, false);
  assert.equal(states.code, "state_key_mismatch");
  const unverified = library.checkShapeLock("minecraft:oak_stairs", "minecraft:glass");
  assert.equal(unverified.ok, false);
  assert.equal(unverified.code, "metadata_unverified");
  const missingStates = library.checkShapeLock("minecraft:oak_stairs", "minecraft:no_states");
  assert.equal(missingStates.ok, false);
  assert.equal(missingStates.code, "state_keys_unknown");
  const missing = library.checkShapeLock("minecraft:oak_stairs", "minecraft:missing");
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "unknown_id");

  library.registry.applyDiscovery({
    descriptors: [descriptor("minecraft:oak_stairs")],
    errors: [],
  });
  const unavailable = library.checkShapeLock("minecraft:oak_slab", "minecraft:oak_stairs");
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, "unavailable");

  const missingFrom = checkShapeLockCompatibility(undefined, undefined);
  assert.equal(missingFrom.ok, false);
  assert.equal(missingFrom.code, "missing_from");
});

test("verified colour source validates records, freezes copies, and never mutates inputs", () => {
  const first = colorRecord("minecraft:stone");
  const valid = colorRecord("minecraft:dirt");
  const duplicate = colorRecord("minecraft:stone", { srgb: [1, 2, 3] });
  const inputs = [
    first,
    { ...valid, srgb: [300, 10, 10] },
    { ...valid, id: "Bad Id" },
    { ...valid, id: "minecraft:bad_hsv", hsv: { h: 360, s: 0, v: 0.5 } },
    { ...valid, id: "minecraft:bad_variance", variance: -1 },
    { ...valid, id: "minecraft:bad_flags", flags: Number.NaN },
    { ...valid, id: "minecraft:bad_oklab", oklab: [0.5, 0] },
    duplicate,
    valid,
  ];
  const snapshot = JSON.parse(JSON.stringify(inputs));
  const source = createVerifiedColorSource(inputs);
  assert.deepEqual(JSON.parse(JSON.stringify(inputs)), snapshot);
  assert.equal(Object.isFrozen(source), true);
  assert.equal(Object.isFrozen(source.records), true);
  assert.equal(Object.isFrozen(source.invalidRecordIds), true);
  const records = source.records;
  assert.deepEqual(Object.keys(records).sort(), ["minecraft:dirt", "minecraft:stone"]);
  assert.equal(records["minecraft:stone"].srgb[0], 100, "first valid duplicate wins");
  assert.equal(source.get("minecraft:stone").id, "minecraft:stone");
  assert.equal(source.get("minecraft:missing"), undefined);
  assert.equal(source.invalidRecordIds.length >= 5, true);
  assert.throws(() => {
    source.records["minecraft:stone"].variance = 9;
  }, TypeError);
  assert.equal(validateVerifiedColorRecord(null).ok, false);
  assert.equal(validateVerifiedColorRecord("nope").ok, false);
  assert.equal(validateVerifiedColorRecord({ id: "Bad Id" }).ok, false);
  assert.equal(validateVerifiedColorRecord(valid).ok, true);
  assert.equal(Object.isFrozen(validateVerifiedColorRecord(valid).record), true);
});

test("colour-critical gating excludes unverified blocks by default and enforces flags/capabilities", () => {
  const source = createVerifiedColorSource([
    colorRecord("minecraft:stone", { flags: 3 }),
    colorRecord("minecraft:dirt", { flags: 1 }),
  ]);
  const library = new BlockLibrary({ colorSource: source });
  library.registry.applyDiscovery({
    descriptors: [
      descriptor("minecraft:stone", metadata({ solidity: "full_cube", safeToReplace: true })),
      descriptor("minecraft:dirt", metadata({ solidity: "full_cube", safeToReplace: false })),
      descriptor("custom:glowblock"),
    ],
    errors: [],
  });
  const stone = library.registry.getBlockRecord("minecraft:stone");
  const dirt = library.registry.getBlockRecord("minecraft:dirt");
  const glow = library.registry.getBlockRecord("custom:glowblock");

  const stoneEligible = isColorCriticalEligible(stone, source);
  assert.equal(stoneEligible.ok, true);
  assert.equal(stoneEligible.color.id, "minecraft:stone");
  assert.equal(isColorCriticalEligible(glow, source).code, "color_unverified");
  assert.equal(isColorCriticalEligible(dirt, source, { requiredFlags: 2 }).code, "flags_unmet");
  assert.equal(isColorCriticalEligible(stone, source, { requiredFlags: 2 }).ok, true);
  const multiFlagSource = createVerifiedColorSource([
    colorRecord("minecraft:lapis", { flags: 5 }),
  ]);
  const multiFlagLibrary = new BlockLibrary({ colorSource: multiFlagSource });
  multiFlagLibrary.registry.applyDiscovery({
    descriptors: [descriptor("minecraft:lapis")],
    errors: [],
  });
  const lapis = multiFlagLibrary.registry.getBlockRecord("minecraft:lapis");
  // flags=5 has bits 1 and 4 but not bit 2; a numeric >= comparison would wrongly accept it.
  assert.equal(
    isColorCriticalEligible(lapis, multiFlagSource, { requiredFlags: 2 }).code,
    "flags_unmet",
  );
  assert.equal(
    isColorCriticalEligible(lapis, multiFlagSource, { requiredFlags: 5 }).ok,
    true,
  );
  assert.equal(
    isColorCriticalEligible(dirt, source, { requiredCapabilities: ["safe_replace"] }).code,
    "unsupported_capability",
  );
  assert.equal(
    isColorCriticalEligible(stone, source, { requiredCapabilities: ["safe_replace"] }).ok,
    true,
  );
  assert.equal(
    isColorCriticalEligible(stone, source, { requiredCapabilities: ["missing_capability"] }).code,
    "unknown_capability",
  );
  assert.equal(isColorCriticalEligible(undefined, source).code, "not_registered");
  assert.throws(() => isColorCriticalEligible(stone, source, { requiredFlags: -2 }), RangeError);

  library.registry.applyDiscovery({
    descriptors: [descriptor("minecraft:dirt")],
    errors: [],
  });
  assert.equal(isColorCriticalEligible(library.registry.getBlockRecord("minecraft:stone"), source).code, "unavailable");
  assert.deepEqual(
    library.getColorCandidates({ requiredCapabilities: ["safe_replace"] }).map((candidate) => candidate.id),
    [],
  );
  assert.deepEqual(library.getColorCandidates().map((candidate) => candidate.id), ["minecraft:dirt"]);
});

test("library synthetic discovery registers unbundled blocks without rebuild and stays non-colour", () => {
  const source = createVerifiedColorSource([colorRecord("minecraft:stone")]);
  const sourceSnapshot = JSON.stringify(source.records);
  const provider = opaqueProvider([
    descriptor("minecraft:stone", metadata({ solidity: "full_cube", safeToReplace: true })),
    descriptor("minecraft:oak_stairs", metadata({ category: "stairs_slabs", solidity: "partial" })),
    descriptor("custom:glowblock"),
  ]);
  const library = new BlockLibrary({ provider, colorSource: source, batchSize: 1 });
  assert.equal(library.startDiscovery(), true);
  const initialStatus = library.getDiscoveryStatus();
  assert.equal(initialStatus.active, true);
  assert.equal(initialStatus.done, false);
  assert.equal(initialStatus.total, 3);
  assert.equal(initialStatus.processed, 0);
  assert.equal(initialStatus.providerCalls, 1);

  let step = library.stepDiscovery();
  assert.equal(step.stepProcessed <= 1, true);
  assert.equal(library.registry.count(), 1);
  let guard = 0;
  while (!step.done && guard < 10) {
    step = library.stepDiscovery();
    guard += 1;
  }
  assert.equal(step.done, true);
  const status = library.getDiscoveryStatus();
  assert.equal(status.active, false);
  assert.equal(status.done, true);
  assert.equal(status.processed, 3);
  assert.equal(status.added, 3);
  assert.equal(status.errors.length, 0);
  assert.equal(status.registryTotal, 3);
  assert.equal(status.registryAvailable, 3);
  assert.equal(status.colorVerified, 1);
  assert.equal(status.colorUnverified, 2);
  assert.equal(status.providerCalls, 1);
  assert.equal(provider.calls, 1);

  const glow = library.getBlock("custom:glowblock");
  assert.equal(glow.ok, true);
  assert.equal(glow.block.colorStatus, "color_unverified");
  assert.equal(glow.block.metadataVerified, false);
  assert.equal(glow.block.classification, "unknown");
  assert.equal(glow.block.available, true);
  const found = library.searchBlocks("GLOWBLOCK");
  assert.deepEqual(found.map((record) => record.id), ["custom:glowblock"]);
  const catalogEntry = library.getCatalogue({ search: "glow" })[0];
  assert.equal(catalogEntry.id, "custom:glowblock");
  assert.equal(catalogEntry.colorIndicator, "unverified");
  assert.equal(catalogEntry.metadataIndicator, "unknown");
  assert.equal(library.checkCapability("custom:glowblock", "full_cube").code, "metadata_unverified");
  assert.deepEqual(library.getColorCandidates().map((candidate) => candidate.id), ["minecraft:stone"]);
  assert.equal(JSON.stringify(source.records), sourceSnapshot);
});

test("library cache methods recover from corrupt input and treat cache as non-authoritative", () => {
  const source = createVerifiedColorSource([colorRecord("minecraft:stone")]);
  const provider = opaqueProvider([descriptor("minecraft:stone"), descriptor("custom:glowblock")]);
  const original = new BlockLibrary({ provider, colorSource: source, batchSize: 10 });
  original.startDiscovery();
  original.runDiscoveryToCompletion();
  const serialized = original.serializeRegistryCache();
  const parsed = original.parseRegistryCache(serialized);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.ids, ["custom:glowblock", "minecraft:stone"]);

  const recovery = new BlockLibrary({
    provider: opaqueProvider([descriptor("minecraft:stone"), descriptor("custom:glowblock")]),
    colorSource: source,
    batchSize: 1,
  });
  const corrupt = recovery.hydrateCache("{corrupt json");
  assert.equal(corrupt.ok, false);
  assert.equal(corrupt.code, "invalid_json");
  assert.equal(recovery.registry.count(), 0);
  assert.equal(recovery.discovery.getProviderCallCount(), 0);

  const invalidSchema = recovery.hydrateCache(
    JSON.stringify({ schemaVersion: "wrong", ids: ["minecraft:stone"] }),
  );
  assert.equal(invalidSchema.ok, false);
  assert.equal(invalidSchema.code, "invalid_version");
  assert.equal(recovery.registry.count(), 0);

  const hydrated = recovery.hydrateCache(serialized);
  assert.equal(hydrated.ok, true);
  const cachedStone = recovery.registry.getBlockRecord("minecraft:stone");
  assert.equal(cachedStone.available, false);
  assert.equal(cachedStone.revalidationNeeded, true);
  assert.equal(cachedStone.colorStatus, "color_unverified");
  assert.equal(recovery.registry.getBlock("minecraft:stone").code, "unavailable");
  assert.equal(recovery.registry.getCatalogue().length, 0);

  assert.equal(recovery.startDiscovery(), true);
  const stepResult = recovery.runDiscoveryToCompletion();
  assert.equal(stepResult.done, true);
  assert.equal(recovery.registry.getBlock("minecraft:stone").ok, true);
  assert.equal(recovery.registry.getBlockRecord("minecraft:stone").colorStatus, "color_verified");
  assert.equal(recovery.registry.getBlock("custom:glowblock").ok, true);
  assert.equal(recovery.discovery.getProviderCallCount(), 1);
});
