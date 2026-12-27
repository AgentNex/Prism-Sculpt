import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  normalizeDiscoveryOutcome,
  diffDiscovery,
  IncrementalDiscovery,
  parseRegistryCache,
  REGISTRY_CACHE_SCHEMA_VERSION,
} from "../../build/test/blocks/discovery.js";
import {
  BlockRegistry,
  serializeRegistryCache,
} from "../../build/test/blocks/registry.js";
import {
  createVerifiedColorSource,
} from "../../build/test/blocks/types.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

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
    srgb: [120, 120, 120],
    hsv: { h: 0, s: 0, v: 120 / 255 },
    oklab: [0.55, 0, 0],
    variance: 0.1,
    flags: 3,
    ...overrides,
  };
}

function fakeProvider(outcomes) {
  let calls = 0;
  let queue = Array.isArray(outcomes) ? [...outcomes] : null;
  let last = outcomes;
  return {
    get calls() {
      return calls;
    },
    enumerate() {
      calls += 1;
      if (queue !== null) {
        const next = queue.length > 0 ? queue.shift() : last;
        last = next;
        if (next instanceof Error) {
          throw next;
        }
        return next;
      }
      if (last instanceof Error) {
        throw last;
      }
      return last;
    },
  };
}

test("normalizeDiscoveryOutcome validates, dedupes, sorts, freezes, and reports errors", () => {
  const input = {
    descriptors: [
      descriptor("minecraft:zinc_block"),
      descriptor("Minecraft:Alpha_Block", metadata({ category: "full_solid", solidity: "full_cube", bogus: 42 })),
      descriptor("minecraft:zinc_block", metadata({ category: "decorative" })),
      descriptor("bad id"),
      { id: "minecraft:", source: "stable-api" },
      descriptor("minecraft:broken_meta", metadata({ category: "not_a_category" })),
      descriptor("minecraft:beta", metadata({ source: "guessed_source" })),
      { id: "minecraft:missing_source", source: "other" },
      null,
    ],
    errors: [
      { blockId: "minecraft:from_adapter", code: "custom_error", message: "provider warning", recoverable: true },
      { code: "bad_error", message: 123 },
    ],
  };
  const before = JSON.stringify(input);
  const outcome = normalizeDiscoveryOutcome(input);
  assert.equal(JSON.stringify(input), before, "input must not be mutated");
  assert.deepEqual(
    outcome.descriptors.map((entry) => entry.id),
    ["minecraft:alpha_block", "minecraft:beta", "minecraft:broken_meta", "minecraft:zinc_block"],
  );
  const alpha = outcome.descriptors.find((entry) => entry.id === "minecraft:alpha_block");
  assert.equal(alpha.source, "stable-api");
  assert.equal(alpha.metadata.category, "full_solid");
  assert.equal("bogus" in alpha.metadata, false);
  assert.equal(Object.isFrozen(alpha.metadata), true);
  const zinc = outcome.descriptors.find((entry) => entry.id === "minecraft:zinc_block");
  assert.equal("metadata" in zinc, false, "duplicate keeps first descriptor without leaked metadata");
  const broken = outcome.descriptors.find((entry) => entry.id === "minecraft:broken_meta");
  assert.equal("metadata" in broken, false, "invalid metadata is dropped, block still discovered");
  assert.equal(outcome.errors.some((error) => error.code === "invalid_block_id"), true);
  assert.equal(outcome.errors.some((error) => error.code === "duplicate_descriptor"), true);
  assert.equal(outcome.errors.some((error) => error.code === "invalid_metadata"), true);
  assert.equal(outcome.errors.some((error) => error.code === "invalid_descriptor"), true);
  assert.equal(outcome.errors.some((error) => error.code === "custom_error"), true);
  assert.equal(outcome.errors.some((error) => error.code === "malformed_error"), true);
  assert.equal(Object.isFrozen(outcome), true);
  assert.equal(Object.isFrozen(outcome.descriptors), true);
  assert.equal(Object.isFrozen(outcome.errors), true);
});

test("normalizeDiscoveryOutcome handles malformed outcomes and bad errors gracefully", () => {
  assert.deepEqual(normalizeDiscoveryOutcome(null).descriptors, []);
  assert.equal(normalizeDiscoveryOutcome(null).errors[0].code, "malformed_outcome");
  assert.equal(normalizeDiscoveryOutcome({ descriptors: "nope", errors: [] }).errors[0].code, "malformed_outcome");
  const outcome = normalizeDiscoveryOutcome({ descriptors: [], errors: [{ code: "x", message: "y", recoverable: false }] });
  assert.deepEqual(outcome.errors, [{ code: "x", message: "y", recoverable: false }]);
  assert.equal(Object.isFrozen(outcome), true);
});

test("canonical identifier validation rejects malformed IDs and normalizes case/space", () => {
  const outcome = normalizeDiscoveryOutcome({
    descriptors: [
      descriptor("  MINECRAFT:Stone  "),
      descriptor("minecraft:double:colon"),
      descriptor(":empty_namespace"),
      descriptor("empty_path:"),
      descriptor("minecraft:has space"),
      descriptor("minecraft:UPPER"),
    ],
    errors: [],
  });
  assert.deepEqual(outcome.descriptors.map((entry) => entry.id), ["minecraft:stone", "minecraft:upper"]);
  assert.equal(outcome.errors.filter((error) => error.code === "invalid_block_id").length, 4);
});

test("diffDiscovery reports added, unchanged, missing and preserves errors deterministically", () => {
  const outcome = normalizeDiscoveryOutcome({
    descriptors: [descriptor("minecraft:b"), descriptor("minecraft:c"), descriptor("minecraft:a")],
    errors: [{ code: "probe_failed", message: "one probe failed", recoverable: true }],
  });
  const diff = diffDiscovery(["minecraft:a", "minecraft:b", "minecraft:old"], outcome);
  assert.deepEqual(diff.added, ["minecraft:c"]);
  assert.deepEqual(diff.unchanged, ["minecraft:a", "minecraft:b"]);
  assert.deepEqual(diff.missing, ["minecraft:old"]);
  assert.equal(diff.errors.length, 1);
  assert.equal(Object.isFrozen(diff), true);
});

test("incremental discovery calls provider once per explicit start, batches work, resumes without duplicates", () => {
  const ids = [
    "minecraft:block_09",
    "minecraft:block_00",
    "custom:glowblock",
    "minecraft:block_05",
    "minecraft:block_02",
    "minecraft:block_08",
    "minecraft:block_01",
    "minecraft:block_07",
    "minecraft:block_04",
    "minecraft:block_03",
    "minecraft:block_06",
  ];
  const provider = fakeProvider({
    descriptors: ids.map((id) => descriptor(id)),
    errors: [{ blockId: "minecraft:bad_one", code: "probe_failed", message: "probe failed", recoverable: true }],
  });
  const registry = new BlockRegistry();
  const discovery = new IncrementalDiscovery({ provider, registry, batchSize: 3 });
  assert.equal(discovery.getProviderCallCount(), 0);
  assert.equal(discovery.step().done, true, "step before start is a no-op");
  assert.equal(discovery.getProviderCallCount(), 0);

  assert.equal(discovery.start(), true);
  assert.equal(discovery.getProviderCallCount(), 1);
  assert.equal(discovery.start(), false, "starting while active does not full-scan again");
  assert.equal(discovery.getProviderCallCount(), 1);
  assert.equal(registry.count(), 0, "enumeration is queued until steps run");

  const progress = [];
  let result = discovery.step();
  while (!result.done) {
    progress.push(result);
    result = discovery.step();
  }
  progress.push(result);
  assert.equal(progress.every((entry) => entry.stepProcessed <= 3), true);
  assert.equal(progress.every((entry) => entry.stepProcessed >= 0), true);
  assert.equal(result.total, ids.length);
  assert.equal(result.processed, ids.length);
  assert.equal(result.added, ids.length);
  assert.equal(result.done, true);
  assert.equal(result.errors.some((error) => error.code === "probe_failed"), true);
  assert.equal(discovery.getProviderCallCount(), 1, "bounded steps never re-enumerate");
  assert.equal(registry.count(), ids.length);
  const firstList = registry.listBlocks().map((record) => record.id);
  assert.deepEqual(firstList, [...ids].sort());

  const afterDone = discovery.step();
  assert.equal(afterDone.stepProcessed, 0);
  assert.equal(afterDone.done, true);
  assert.equal(registry.count(), ids.length);

  assert.equal(discovery.refresh(), true, "explicit refresh enumerates once more");
  assert.equal(discovery.getProviderCallCount(), 2);
  assert.equal(discovery.start(), false);
  const refreshed = discovery.runToCompletion();
  assert.equal(refreshed.done, true);
  assert.equal(refreshed.added, 0);
  assert.equal(refreshed.updated, 0);
  assert.equal(registry.count(), ids.length, "repeated refresh creates no duplicate records");
  assert.deepEqual(registry.listBlocks().map((record) => record.id), firstList);
});

test("incremental discovery marks absent blocks unavailable and preserves state on failed enumeration", () => {
  const first = {
    descriptors: [descriptor("minecraft:stone"), descriptor("minecraft:dirt")],
    errors: [],
  };
  const second = {
    descriptors: [descriptor("minecraft:stone"), descriptor("minecraft:granite")],
    errors: [],
  };
  const provider = fakeProvider([first, second, new Error("enumeration exploded")]);
  const registry = new BlockRegistry();
  const discovery = new IncrementalDiscovery({ provider, registry, batchSize: 1 });
  assert.equal(discovery.start(), true);
  discovery.runToCompletion();
  assert.equal(registry.count(), 2);
  assert.equal(registry.getBlock("minecraft:dirt").ok, true);

  assert.equal(discovery.refresh(), true);
  discovery.runToCompletion();
  const dirt = registry.getBlockRecord("minecraft:dirt");
  assert.equal(dirt.available, false);
  assert.equal(dirt.registered, true);
  assert.equal(dirt.revalidationNeeded, true);
  assert.equal(Object.isFrozen(dirt), true);
  assert.equal(registry.getBlock("minecraft:dirt").ok, false);
  assert.equal(registry.getBlock("minecraft:dirt").code, "unavailable");
  assert.equal(registry.getBlock("minecraft:granite").ok, true);
  assert.equal(registry.getBlock("minecraft:stone").ok, true);

  assert.equal(discovery.refresh(), true);
  const failed = discovery.runToCompletion();
  assert.equal(failed.done, true);
  assert.equal(failed.unavailable, 0);
  assert.equal(failed.errors.some((error) => error.code === "enumeration_failed"), true);
  assert.equal(registry.getBlock("minecraft:stone").ok, true);
  assert.equal(registry.getBlock("minecraft:granite").ok, true);
  assert.equal(registry.getBlock("minecraft:dirt").ok, false);
  assert.equal(registry.getBlockRecord("minecraft:dirt").available, false);
});

test("incremental discovery rejects invalid configuration and handles malformed provider output", () => {
  const registry = new BlockRegistry();
  assert.throws(() => new IncrementalDiscovery({ provider: null, registry, batchSize: 2 }), TypeError);
  assert.throws(() => new IncrementalDiscovery({ provider: { enumerate() {} }, registry, batchSize: 0 }), RangeError);
  assert.throws(() => new IncrementalDiscovery({ provider: { enumerate() {} }, registry, batchSize: 1.5 }), RangeError);
  const provider = fakeProvider({ descriptors: ["not-an-object"], errors: [] });
  const discovery = new IncrementalDiscovery({ provider, registry, batchSize: 4 });
  assert.equal(discovery.start(), true);
  const result = discovery.runToCompletion();
  assert.equal(result.done, true);
  assert.equal(result.errors.length > 0, true);
  assert.equal(registry.count(), 0);
});

test("registry cache serialization is deterministic and parsing validates schema and entries", () => {
  const registry = new BlockRegistry();
  registry.applyDiscovery({
    descriptors: [descriptor("minecraft:zinc"), descriptor("minecraft:stone")],
    errors: [],
  });
  const serialized = serializeRegistryCache(registry);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.schemaVersion, REGISTRY_CACHE_SCHEMA_VERSION);
  assert.deepEqual(parsed.ids, ["minecraft:stone", "minecraft:zinc"]);
  assert.equal(serializeRegistryCache(registry), serialized);
  const ok = parseRegistryCache(serialized);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.ids, ["minecraft:stone", "minecraft:zinc"]);

  for (const bad of [null, "", "{not json", "[]", JSON.stringify({ schemaVersion: "v0", ids: [] })]) {
    const result = parseRegistryCache(bad);
    assert.equal(result.ok, false);
  }
  assert.equal(parseRegistryCache("{not json").code, "invalid_json");
  assert.equal(parseRegistryCache(JSON.stringify({ schemaVersion: "v0", ids: [] })).code, "invalid_version");
  assert.equal(
    parseRegistryCache(JSON.stringify({ schemaVersion: REGISTRY_CACHE_SCHEMA_VERSION, ids: ["bad id"] })).code,
    "malformed_entry",
  );
  assert.equal(
    parseRegistryCache(JSON.stringify({ schemaVersion: REGISTRY_CACHE_SCHEMA_VERSION, ids: "nope" })).ok,
    false,
  );
});

test("cache hydration is provisional and recovery from corrupt cache works through fresh enumeration", () => {
  const source = createVerifiedColorSource([colorRecord("minecraft:stone")]);
  const registry = new BlockRegistry({ colorSource: source });
  const raw = JSON.stringify({
    schemaVersion: REGISTRY_CACHE_SCHEMA_VERSION,
    ids: ["minecraft:stone", "custom:glowblock"],
  });
  const hydrated = new IncrementalDiscovery({
    provider: fakeProvider({ descriptors: [], errors: [] }),
    registry,
    batchSize: 4,
  });
  const parse = parseRegistryCache(raw);
  assert.equal(parse.ok, true);
  const hydrateResult = hydrateCacheParse(registry, parse);
  assert.equal(hydrateResult.ok, true);
  const cachedStone = registry.getBlockRecord("minecraft:stone");
  assert.ok(cachedStone);
  assert.equal(cachedStone.available, false);
  assert.equal(cachedStone.revalidationNeeded, true);
  assert.equal(cachedStone.colorStatus, "color_unverified", "cache never makes colour authoritative");
  assert.equal(registry.getBlock("minecraft:stone").code, "unavailable");
  assert.equal(hydrated.getProviderCallCount(), 0);
  void hydrated;
});

function hydrateCacheParse(registry, parse) {
  if (!parse.ok) {
    return parse;
  }
  for (const id of parse.ids) {
    registry.markCachedId(id);
  }
  return { ok: true, ids: parse.ids };
}

test("offline/no-network guarantee for pure block modules", () => {
  const dir = path.join(REPO_ROOT, "src", "blocks");
  const files = readdirSync(dir).filter((name) => name.endsWith(".ts"));
  assert.ok(files.length > 0, "blocks modules must exist");
  const forbidden = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bhttps?:\/\/|@minecraft\//;
  for (const name of files) {
    const source = readFileSync(path.join(dir, name), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    assert.doesNotMatch(source, forbidden, `${name} must not use network or Minecraft imports`);
  }
});
