import test from "node:test";
import assert from "node:assert/strict";

import {
  BlockRegistry,
} from "../../build/test/blocks/registry.js";
import {
  IncrementalDiscovery,
} from "../../build/test/blocks/discovery.js";
import {
  createVerifiedColorSource,
} from "../../build/test/blocks/types.js";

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
    srgb: [125, 125, 125],
    hsv: { h: 0, s: 0, v: 0.49 },
    oklab: [0.56, 0, 0],
    variance: 0.2,
    flags: 3,
    ...overrides,
  };
}

function frozenClone(value) {
  return JSON.parse(JSON.stringify(value));
}

test("newly discovered block defaults to conservative orthogonal states", () => {
  const registry = new BlockRegistry();
  const result = registry.registerDescriptor(descriptor("minecraft:stone"));
  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  assert.equal(result.duplicate, false);
  assert.equal(result.changed, true);
  const record = result.record;
  assert.equal(Object.isFrozen(record), true);
  assert.equal(record.id, "minecraft:stone");
  assert.equal(record.discovered, true);
  assert.equal(record.registered, true);
  assert.equal(record.available, true);
  assert.equal(record.metadataVerified, false);
  assert.equal("metadata" in record, false);
  assert.equal(record.colorStatus, "color_unverified");
  assert.equal(record.classification, "unknown");
  assert.equal(record.capabilities.full_cube, "unknown");
  assert.equal(record.capabilities.safe_replace, "unknown");
  assert.equal(record.capabilities.shape_lock, "unknown");
  assert.equal(Object.isFrozen(record.capabilities), true);
  assert.equal(record.revalidationNeeded, true);
  assert.equal(record.firstDiscoveredAtOrder, 0);

  const lookup = registry.getBlock("minecraft:stone");
  assert.equal(lookup.ok, true);
  assert.equal(lookup.block, record);
  assert.equal(Object.isFrozen(lookup.block), true);
  assert.throws(() => {
    lookup.block.available = false;
  }, TypeError);

  assert.deepEqual(registry.getStateTags("minecraft:stone"), [
    "discovered",
    "registered",
    "color_unverified",
  ]);
  assert.equal(registry.count(), 1);
});

test("invalid identifiers and invalid metadata are rejected with distinct errors", () => {
  const registry = new BlockRegistry();
  assert.equal(registry.registerDescriptor(descriptor("bad id")).code, "invalid_id");
  assert.equal(registry.registerDescriptor({ id: "minecraft:stone", source: "unknown-source" }).code, "invalid_descriptor");
  const badMeta = registry.registerDescriptor(
    descriptor("minecraft:stone", metadata({ category: "made_up", safeToReplace: "yes" })),
  );
  assert.equal(badMeta.ok, false);
  assert.equal(badMeta.code, "invalid_metadata");
  assert.equal(registry.count(), 0);

  assert.equal(registry.getBlock("bad id").code, "invalid_id");
  assert.equal(registry.getBlock("minecraft:missing").code, "unknown_id");
  assert.equal(registry.getBlockRecord("bad id"), undefined);
  assert.equal(registry.getBlockRecord("minecraft:missing"), undefined);
});

test("verified colour source sets color_verified without being mutated by registry operations", () => {
  const sourceRecord = colorRecord("minecraft:stone");
  const inputSnapshot = frozenClone(sourceRecord);
  const source = createVerifiedColorSource([sourceRecord]);
  const registry = new BlockRegistry({ colorSource: source });
  const result = registry.registerDescriptor(descriptor("minecraft:stone"));
  assert.equal(result.ok, true);
  assert.equal(result.record.colorStatus, "color_verified");
  assert.equal(result.record.metadataVerified, false);
  assert.deepEqual(registry.getStateTags("minecraft:stone"), [
    "discovered",
    "registered",
    "color_verified",
  ]);

  registry.registerDescriptor(descriptor("custom:new_block"));
  registry.applyDiscovery({
    descriptors: [descriptor("minecraft:stone"), descriptor("custom:new_block"), descriptor("custom:third")],
    errors: [],
  });
  registry.searchBlocks("stone");
  registry.filterBlocks({ colorStatus: "color_verified" });
  registry.getCatalogue();
  const verified = source.get("minecraft:stone");
  assert.ok(verified);
  assert.equal(Object.isFrozen(verified), true);
  assert.equal(Object.isFrozen(verified.srgb), true);
  assert.equal(Object.isFrozen(source.records), true);
  assert.equal(Object.isFrozen(source), true);
  assert.deepEqual(inputSnapshot, frozenClone(sourceRecord));
  assert.throws(() => {
    source.records["minecraft:stone"].srgb[0] = 0;
  }, TypeError);
  assert.equal(verified.srgb[0], 125);
});

test("duplicate registration is rejected without a second record and ordering is deterministic", () => {
  const outcomeForward = {
    descriptors: [descriptor("minecraft:stone"), descriptor("custom:alpha"), descriptor("minecraft:dirt")],
    errors: [],
  };
  const outcomeReverse = {
    descriptors: [descriptor("minecraft:dirt"), descriptor("custom:alpha"), descriptor("minecraft:stone")],
    errors: [],
  };
  const regA = new BlockRegistry();
  const regB = new BlockRegistry();
  const summaryA = regA.applyDiscovery(outcomeForward);
  const summaryB = regB.applyDiscovery(outcomeReverse);
  assert.equal(summaryA.added, 3);
  assert.equal(summaryA.total, 3);
  assert.equal(summaryB.added, 3);
  assert.deepEqual(regA.listBlocks().map((record) => record.id), ["custom:alpha", "minecraft:dirt", "minecraft:stone"]);
  assert.deepEqual(regB.listBlocks().map((record) => record.id), regA.listBlocks().map((record) => record.id));
  for (const id of ["custom:alpha", "minecraft:dirt", "minecraft:stone"]) {
    assert.equal(regA.getBlockRecord(id).firstDiscoveredAtOrder, regB.getBlockRecord(id).firstDiscoveredAtOrder);
  }

  const beforeOrder = regA.getBlockRecord("minecraft:stone").firstDiscoveredAtOrder;
  const duplicate = regA.registerDescriptor(descriptor("minecraft:stone"));
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.created, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.changed, false);
  assert.equal(regA.count(), 3);
  assert.equal(regA.getBlockRecord("minecraft:stone").firstDiscoveredAtOrder, beforeOrder);

  const repeat = regA.applyDiscovery(outcomeForward);
  assert.equal(repeat.added, 0);
  assert.equal(repeat.updated, 0);
  assert.equal(repeat.unchanged, 3);
  assert.equal(regA.count(), 3);
});

test("metadata updates revalidate classification and capabilities idempotently", () => {
  const registry = new BlockRegistry();
  const first = registry.registerDescriptor(descriptor("minecraft:stone"));
  const order = first.record.firstDiscoveredAtOrder;

  const verified = registry.registerDescriptor(
    descriptor(
      "minecraft:stone",
      metadata({
        category: "full_solid",
        solidity: "full_cube",
        safeToReplace: true,
        familyKey: "cube_family",
        stateKeys: ["axis"],
      }),
    ),
  );
  assert.equal(verified.ok, true);
  assert.equal(verified.created, false);
  assert.equal(verified.duplicate, true);
  assert.equal(verified.changed, true);
  assert.equal(verified.record.firstDiscoveredAtOrder, order);
  assert.equal(verified.record.metadataVerified, true);
  assert.equal(verified.record.classification, "full_solid");
  assert.equal(verified.record.capabilities.full_cube, "verified");
  assert.equal(verified.record.capabilities.safe_replace, "verified");
  assert.equal(verified.record.capabilities.shape_lock, "verified");
  assert.equal(verified.record.revalidationNeeded, false);
  assert.equal(Object.isFrozen(verified.record.metadata), true);
  assert.deepEqual(registry.getStateTags("minecraft:stone", "full_cube"), [
    "discovered",
    "registered",
    "metadata_verified",
    "color_unverified",
  ]);

  const repeat = registry.registerDescriptor(
    descriptor(
      "minecraft:stone",
      metadata({
        category: "full_solid",
        solidity: "full_cube",
        safeToReplace: true,
        familyKey: "cube_family",
        stateKeys: ["axis"],
      }),
    ),
  );
  assert.equal(repeat.changed, false);
  assert.equal(repeat.created, false);
  assert.equal(registry.count(), 1);

  const stairs = registry.registerDescriptor(
    descriptor(
      "minecraft:stone_stairs",
      metadata({
        category: "stairs_slabs",
        solidity: "partial",
        safeToReplace: false,
        familyKey: "stairs_family",
        stateKeys: ["facing", "half"],
      }),
    ),
  );
  assert.equal(stairs.record.classification, "stairs_slabs");
  assert.equal(stairs.record.capabilities.full_cube, "unsupported");
  assert.equal(stairs.record.capabilities.safe_replace, "unsupported");
  assert.equal(stairs.record.capabilities.shape_lock, "verified");
  assert.deepEqual(registry.getStateTags("minecraft:stone_stairs", "full_cube"), [
    "discovered",
    "registered",
    "metadata_verified",
    "color_unverified",
    "unsupported",
  ]);
});

test("unknown metadata remains explicitly unknown and is never inferred from identifiers", () => {
  const registry = new BlockRegistry();
  registry.applyDiscovery({
    descriptors: [
      descriptor("minecraft:stone_stairs"),
      descriptor("minecraft:glass"),
      descriptor("minecraft:sand"),
      descriptor("minecraft:oak_door"),
    ],
    errors: [],
  });
  for (const id of ["minecraft:stone_stairs", "minecraft:glass", "minecraft:sand", "minecraft:oak_door"]) {
    const record = registry.getBlockRecord(id);
    assert.equal(record.metadataVerified, false);
    assert.equal(record.classification, "unknown");
    assert.equal(record.colorStatus, "color_unverified");
    assert.equal(record.capabilities.full_cube, "unknown");
    assert.equal(record.capabilities.safe_replace, "unknown");
    assert.equal(record.capabilities.shape_lock, "unknown");
  }
  assert.equal(registry.listByCategory("full_solid").length, 0);
  assert.equal(registry.listByCategory("unknown").length, 4);
});

test("missing blocks become unavailable, leave default catalogue, and can be reactivated", () => {
  const registry = new BlockRegistry();
  const applied = registry.applyDiscovery({
    descriptors: [descriptor("minecraft:stone"), descriptor("minecraft:dirt")],
    errors: [],
  });
  assert.equal(applied.added, 2);

  const failed = registry.applyDiscovery({
    descriptors: [],
    errors: [{ code: "enumeration_failed", message: "API failed", recoverable: true }],
  });
  assert.equal(failed.unavailable, 0);
  assert.equal(registry.getBlock("minecraft:stone").ok, true);
  assert.equal(registry.getBlock("minecraft:dirt").ok, true);
  assert.equal(failed.errors.length, 1);

  const removed = registry.applyDiscovery({
    descriptors: [descriptor("minecraft:stone")],
    errors: [],
  });
  assert.equal(removed.unavailable, 1);
  const dirt = registry.getBlockRecord("minecraft:dirt");
  assert.equal(dirt.available, false);
  assert.equal(dirt.revalidationNeeded, true);
  assert.equal(Object.isFrozen(dirt), true);
  assert.equal(registry.getBlock("minecraft:dirt").ok, false);
  assert.equal(registry.getBlock("minecraft:dirt").code, "unavailable");
  assert.equal(registry.getBlock("minecraft:dirt").message.includes("unavailable"), true);
  assert.deepEqual(registry.getStateTags("minecraft:dirt"), [
    "discovered",
    "registered",
    "color_unverified",
    "unavailable",
  ]);
  assert.deepEqual(registry.getCatalogue().map((entry) => entry.id), ["minecraft:stone"]);
  assert.deepEqual(registry.getCatalogue({ includeUnavailable: true }).map((entry) => entry.id), [
    "minecraft:dirt",
    "minecraft:stone",
  ]);

  const reactivated = registry.applyDiscovery({
    descriptors: [descriptor("minecraft:stone"), descriptor("minecraft:dirt")],
    errors: [],
  });
  assert.equal(reactivated.added, 0);
  assert.equal(reactivated.updated, 1);
  assert.equal(registry.getBlock("minecraft:dirt").ok, true);
  assert.equal(registry.getBlockRecord("minecraft:dirt").available, true);
  assert.equal(registry.getBlockRecord("minecraft:dirt").revalidationNeeded, true);
});

test("lookup, filter, search, category and catalogue APIs are deterministic and gated", () => {
  const source = createVerifiedColorSource([colorRecord("minecraft:stone")]);
  const registry = new BlockRegistry({ colorSource: source });
  registry.applyDiscovery({
    descriptors: [
      descriptor(
        "minecraft:stone",
        metadata({ category: "full_solid", solidity: "full_cube", safeToReplace: true, familyKey: "cube", stateKeys: ["axis"] }),
      ),
      descriptor(
        "minecraft:oak_stairs",
        metadata({ category: "stairs_slabs", solidity: "partial", familyKey: "stairs", stateKeys: ["facing", "half"] }),
      ),
      descriptor("custom:glowblock"),
      descriptor("minecraft:glass"),
    ],
    errors: [],
  });
  registry.applyDiscovery({
    descriptors: [
      descriptor("minecraft:stone"),
      descriptor("minecraft:oak_stairs"),
      descriptor("custom:glowblock"),
    ],
    errors: [],
  });

  assert.equal(registry.getBlock("MINECRAFT:STONE").ok, true);
  assert.equal(registry.getBlock("custom:glowblock").ok, true);
  assert.equal(registry.getBlock("minecraft:glass").code, "unavailable");

  assert.deepEqual(registry.filterBlocks({ category: "stairs_slabs" }).map((record) => record.id), ["minecraft:oak_stairs"]);
  assert.deepEqual(registry.filterBlocks({ colorStatus: "color_verified" }).map((record) => record.id), ["minecraft:stone"]);
  assert.deepEqual(registry.filterBlocks({ metadataVerified: true }).map((record) => record.id), [
    "minecraft:oak_stairs",
    "minecraft:stone",
  ]);
  assert.deepEqual(
    registry.filterBlocks({ capability: "full_cube", capabilityStatus: "verified" }).map((record) => record.id),
    ["minecraft:stone"],
  );
  assert.deepEqual(registry.filterBlocks({ includeUnavailable: true }).map((record) => record.id), [
    "custom:glowblock",
    "minecraft:glass",
    "minecraft:oak_stairs",
    "minecraft:stone",
  ]);
  assert.deepEqual(registry.filterBlocks({ available: false }).map((record) => record.id), ["minecraft:glass"]);
  assert.deepEqual(registry.filterBlocks({ search: "GLOW" }).map((record) => record.id), ["custom:glowblock"]);
  assert.deepEqual(registry.filterBlocks({ limit: 2 }).map((record) => record.id), ["custom:glowblock", "minecraft:oak_stairs"]);

  assert.deepEqual(registry.searchBlocks("stone").map((record) => record.id), ["minecraft:stone"]);
  assert.deepEqual(registry.searchBlocks("", { limit: 3 }).map((record) => record.id), [
    "custom:glowblock",
    "minecraft:oak_stairs",
    "minecraft:stone",
  ]);
  assert.deepEqual(registry.searchBlocks("", { limit: 0 }), []);
  assert.throws(() => registry.searchBlocks("", { limit: -1 }), RangeError);
  assert.throws(() => registry.searchBlocks("", { limit: 1.5 }), RangeError);
  assert.deepEqual(registry.listByCategory("unknown").map((record) => record.id), ["custom:glowblock"]);

  const catalogue = registry.getCatalogue();
  assert.deepEqual(catalogue.map((entry) => entry.id), ["custom:glowblock", "minecraft:oak_stairs", "minecraft:stone"]);
  const glow = catalogue.find((entry) => entry.id === "custom:glowblock");
  assert.equal(glow.colorStatus, "color_unverified");
  assert.equal(glow.colorIndicator, "unverified");
  assert.equal(glow.metadataVerified, false);
  assert.equal(glow.metadataIndicator, "unknown");
  assert.equal(glow.category, "unknown");
  assert.equal(glow.available, true);
  assert.equal(Object.isFrozen(glow), true);
  assert.equal("srgb" in glow, false);
  assert.equal("hsv" in glow, false);
  assert.equal("oklab" in glow, false);
  const stone = catalogue.find((entry) => entry.id === "minecraft:stone");
  assert.equal(stone.colorStatus, "color_verified");
  assert.equal(stone.colorIndicator, "verified");

  const stats = registry.getStats();
  assert.deepEqual(stats, {
    total: 4,
    available: 3,
    unavailable: 1,
    metadataVerified: 2,
    colorVerified: 1,
    colorUnverified: 3,
  });
});

test("verified colour candidates exclude color_unverified and enforce required flags", () => {
  const source = createVerifiedColorSource([
    colorRecord("minecraft:stone", { flags: 3 }),
    colorRecord("minecraft:dirt", { flags: 1 }),
  ]);
  const registry = new BlockRegistry({ colorSource: source });
  registry.applyDiscovery({
    descriptors: [
      descriptor("minecraft:stone", metadata({ solidity: "full_cube", safeToReplace: true })),
      descriptor("minecraft:dirt", metadata({ solidity: "full_cube", safeToReplace: false })),
      descriptor("minecraft:glass"),
      descriptor("custom:glowblock"),
    ],
    errors: [],
  });
  const all = registry.getColorCandidates();
  assert.deepEqual(all.map((candidate) => candidate.id), ["minecraft:dirt", "minecraft:stone"]);
  assert.equal(all.every((candidate) => candidate.record.colorStatus === "color_verified"), true);
  assert.equal(all.every((candidate) => candidate.color.id === candidate.id), true);
  assert.equal(Object.isFrozen(all), true);
  assert.equal(all.some((candidate) => candidate.id === "custom:glowblock"), false);
  assert.equal(all.some((candidate) => candidate.id === "minecraft:glass"), false);

  assert.deepEqual(
    registry.getColorCandidates({ requiredFlags: 2 }).map((candidate) => candidate.id),
    ["minecraft:stone"],
  );
  assert.deepEqual(
    registry.getColorCandidates({ requiredCapabilities: ["safe_replace"] }).map((candidate) => candidate.id),
    ["minecraft:stone"],
  );
  assert.deepEqual(registry.getColorCandidates({ requiredFlags: 0 }).map((candidate) => candidate.id), [
    "minecraft:dirt",
    "minecraft:stone",
  ]);
  assert.throws(() => registry.getColorCandidates({ requiredFlags: -1 }), RangeError);
  assert.throws(() => registry.getColorCandidates({ requiredFlags: 1.2 }), RangeError);
});

test("large 10k synthetic registry remains responsive and bounded incremental steps stay bounded", { timeout: 30000 }, () => {
  const count = 10000;
  const ids = [];
  for (let index = 0; index < count; index += 1) {
    ids.push(`minecraft:block_${String(index).padStart(5, "0")}`);
  }
  const shuffled = ids.sort((left, right) => (left < right ? 1 : left > right ? -1 : 0));
  const provider = {
    calls: 0,
    enumerate() {
      this.calls += 1;
      return { descriptors: shuffled.map((id) => descriptor(id)), errors: [] };
    },
  };
  const registry = new BlockRegistry();
  const discovery = new IncrementalDiscovery({ provider, registry, batchSize: 500 });
  const startedAt = Date.now();
  assert.equal(discovery.start(), true);
  let steps = 0;
  let result = discovery.step();
  while (!result.done) {
    steps += 1;
    assert.equal(result.stepProcessed <= 500, true);
    result = discovery.step();
  }
  const elapsed = Date.now() - startedAt;
  assert.equal(result.total, count);
  assert.equal(result.processed, count);
  assert.equal(result.added, count);
  assert.equal(steps, 19);
  assert.equal(registry.count(), count);
  assert.equal(registry.getBlock("minecraft:block_00000").ok, true);
  assert.equal(registry.getBlock("minecraft:block_05000").ok, true);
  assert.equal(registry.getBlock("minecraft:block_09999").ok, true);
  assert.equal(registry.searchBlocks("block_0999").length, 10);
  assert.equal(registry.filterBlocks({ category: "unknown" }).length, count);
  assert.equal(registry.filterBlocks({ limit: 3 }).length, 3);
  assert.equal(registry.getCatalogue().length, count);
  assert.equal(elapsed < 20000, true, `large registry flow took ${elapsed}ms`);

  assert.equal(discovery.refresh(), true);
  const refreshed = discovery.runToCompletion();
  assert.equal(refreshed.added, 0);
  assert.equal(registry.count(), count);
  assert.equal(provider.calls, 2);
  assert.equal(registry.getBlock("minecraft:block_09999").ok, true);
});
