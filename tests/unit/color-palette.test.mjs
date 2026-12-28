import test from "node:test";
import assert from "node:assert/strict";

import {
  COLOR_WEIGHT_VARIANCE,
  PALETTE_SCHEMA_VERSION,
  PALETTE_ENTRIES,
  PALETTE_METADATA,
  PALETTE_OUTPUT_SHA256,
  createPaletteColorSource,
  eligibleCandidatesFromLibrary,
  pickUniqueCandidates,
  rankColorCandidates,
  scoreColorCandidate,
  selectNearestCandidate,
  validateGeneratedPaletteEntries,
} from "../../build/test/color/palette.js";
import { createVerifiedColorSource } from "../../build/test/blocks/types.js";
import { BlockLibrary } from "../../build/test/blocks/library.js";
import { assertClose, candidate, colorRecord, descriptor, providerFor } from "./color-test-helpers.mjs";

test("generated palette is complete, self-consistent, frozen, and bridged to verified colour records", () => {
  assert.equal(PALETTE_SCHEMA_VERSION, "1");
  assert.equal(PALETTE_METADATA.schemaVersion, "1");
  assert.equal(PALETTE_METADATA.entryCount, PALETTE_ENTRIES.length);
  assert.equal(PALETTE_METADATA.entryCount, 221);
  assert.equal(PALETTE_METADATA.targetEntries, 500);
  assert.equal(PALETTE_METADATA.shortfall, 279);
  assert.match(PALETTE_METADATA.shortfallReason, /below|shortfall/i);
  assert.match(PALETTE_OUTPUT_SHA256, /^[0-9a-f]{64}$/);
  assert.equal(Object.isFrozen(PALETTE_ENTRIES), true);
  assert.equal(Object.isFrozen(PALETTE_METADATA), true);
  assert.equal(Object.isFrozen(PALETTE_METADATA.transformationParameters), true);

  const ids = PALETTE_ENTRIES.map((entry) => entry.id);
  assert.deepEqual(ids, [...ids].sort());
  assert.equal(new Set(ids).size, ids.length);
  for (const entry of PALETTE_ENTRIES) {
    assert.equal(Object.isFrozen(entry), true);
    assert.equal(Object.isFrozen(entry.lab), true);
    assert.equal(Object.isFrozen(entry.hsv), true);
    assert.deepEqual(
      Object.keys(entry).filter(
        (key) => !["id", "lab", "hsv", "v", "flags", "familyKey", "stateKeys"].includes(key),
      ),
      [],
    );
    assert.ok(Number.isFinite(entry.lab[0]) && entry.lab[0] >= 0 && entry.lab[0] <= 1);
    assert.ok(Number.isFinite(entry.hsv[0]) && entry.hsv[0] >= 0 && entry.hsv[0] < 360);
    assert.ok(entry.hsv[1] >= 0 && entry.hsv[1] <= 1);
    assert.ok(entry.hsv[2] >= 0 && entry.hsv[2] <= 1);
    assert.ok(entry.v >= 0 && entry.v <= 1);
    assert.equal(entry.flags & 1, 1);
  }

  const validation = validateGeneratedPaletteEntries(PALETTE_ENTRIES, PALETTE_METADATA);
  assert.equal(validation.ok, true);
  assert.deepEqual(validation.errors, []);
  assert.equal(validateGeneratedPaletteEntries(PALETTE_ENTRIES.slice(1), PALETTE_METADATA).ok, false);
  assert.equal(
    validateGeneratedPaletteEntries(
      [
        { ...PALETTE_ENTRIES[0] },
        { ...PALETTE_ENTRIES[0] },
      ],
      PALETTE_METADATA,
    ).ok,
    false,
  );
  assert.equal(
    validateGeneratedPaletteEntries(
      [{ ...PALETTE_ENTRIES[0], hsv: [360, 0.5, 0.5] }],
      { ...PALETTE_METADATA, entryCount: 1 },
    ).ok,
    false,
  );

  const source = createPaletteColorSource();
  assert.deepEqual(source.invalidRecordIds, []);
  assert.equal(Object.keys(source.records).length, PALETTE_ENTRIES.length);
  const stone = source.get("minecraft:stone");
  assert.ok(stone);
  assert.equal(stone.id, "minecraft:stone");
  assert.equal(Object.isFrozen(stone), true);
  assert.equal(stone.flags & 1, 1);
  assert.equal(stone.provenance.source, "MCBlockColors");
  assert.equal(stone.provenance.license, "MIT");
  assert.equal(stone.provenance.version, "e8b3f57cdd012ada1344d20efce4c157602ecb83");
  assert.equal(stone.hsv.h >= 0 && stone.hsv.h < 360, true);
  assert.equal(source.get("custom:not_in_palette"), undefined);

  // Building a fresh source must not mutate the generated database.
  assert.equal(PALETTE_ENTRIES.length, 221);
  assert.equal(PALETTE_ENTRIES.every((entry) => Object.isFrozen(entry)), true);
});

test("candidate scoring uses Oklab distance plus explicit variance penalty and lexical tie-break", () => {
  assert.equal(COLOR_WEIGHT_VARIANCE, 0.05);
  const a = candidate("minecraft:a", [0.5, 0, 0], 0.4);
  const b = candidate("minecraft:b", [0.51, 0, 0], 0.2);
  const target = [0.5, 0, 0];
  const scoreA = scoreColorCandidate(a, target, 0.2);
  const scoreB = scoreColorCandidate(b, target, 0.2);
  assert.equal(scoreA.id, "minecraft:a");
  assert.equal(scoreA.colorDistance, 0);
  assert.equal(scoreA.varianceDifference, 0.2);
  assertClose(scoreA.variancePenalty, 0.01, 1e-12, "variance penalty");
  assertClose(scoreA.score, 0.01, 1e-12, "score");
  assert.ok(Math.abs(scoreB.colorDistance - 0.01) < 1e-12);
  assert.equal(scoreB.variancePenalty, 0);
  assert.equal(scoreB.score, scoreB.colorDistance);

  // Identical scores resolve by lexical id.
  const tieB = candidate("minecraft:b", [0.5, 0, 0], 0.2);
  const tieA = candidate("minecraft:a", [0.5, 0, 0], 0.2);
  const ranked = rankColorCandidates([tieB, tieA], target, 0.2);
  assert.deepEqual(ranked.map((entry) => entry.id), ["minecraft:a", "minecraft:b"]);

  // Variance weight is explicit and changes ranking predictably.
  const roughExact = candidate("minecraft:rough_exact", [0.5, 0, 0], 0.9);
  const smoothFar = candidate("minecraft:smooth_far", [0.65, 0, 0], 0.1);
  const lowWeight = rankColorCandidates([roughExact, smoothFar], target, 0.1, {
    varianceWeight: 0.05,
  });
  assert.equal(lowWeight[0].id, "minecraft:rough_exact");
  const highWeight = rankColorCandidates([roughExact, smoothFar], target, 0.1, {
    varianceWeight: 0.5,
  });
  assert.equal(highWeight[0].id, "minecraft:smooth_far");
  assert.ok(highWeight[0].score < highWeight[1].score);
  const zeroWeight = scoreColorCandidate(roughExact, target, 0.1, { varianceWeight: 0 });
  assert.equal(zeroWeight.variancePenalty, 0);
  assertClose(scoreColorCandidate(smoothFar, target, 0.1, { varianceWeight: 0 }).score, 0.15, 1e-12, "zero-weight score");

  // Invalid inputs are rejected rather than defaulted.
  assert.throws(() => scoreColorCandidate(a, [Number.NaN, 0, 0], 0.2), RangeError);
  assert.throws(() => scoreColorCandidate(a, target, 1.5), RangeError);
  assert.throws(() => scoreColorCandidate(a, target, 0.2, { varianceWeight: -1 }), RangeError);
  assert.throws(() => rankColorCandidates([], [0, 0, 0], 0, { varianceWeight: Infinity }), RangeError);
  assert.equal(selectNearestCandidate([], target, 0.2), undefined);
  assert.equal(selectNearestCandidate([b, a], target, 0.2).id, "minecraft:a");
});

test("greedy unique selection never repeats candidates and stops at availability", () => {
  const candidates = [
    candidate("minecraft:a", [0.2, 0, 0], 0.1),
    candidate("minecraft:b", [0.5, 0, 0], 0.1),
    candidate("minecraft:c", [0.8, 0, 0], 0.1),
  ];
  const targets = [
    [0.2, 0, 0],
    [0.5, 0, 0],
    [0.8, 0, 0],
    [0.5, 0, 0],
  ];
  const picked = pickUniqueCandidates(candidates, targets);
  assert.deepEqual(picked.map((entry) => entry.id), ["minecraft:a", "minecraft:b", "minecraft:c"]);
  assert.equal(new Set(picked.map((entry) => entry.id)).size, picked.length);
  assert.equal(pickUniqueCandidates([], targets).length, 0);
});

test("registry-aware eligibility excludes color_unverified and unavailable blocks while verified entries work", () => {
  const verifiedSource = createVerifiedColorSource([
    colorRecord("minecraft:stone", { oklab: [0.5, 0, 0], variance: 0.1 }),
    colorRecord("minecraft:dirt", { oklab: [0.55, 0.02, 0.05], variance: 0.2 }),
  ]);
  const library = new BlockLibrary({
    provider: providerFor([
      descriptor("minecraft:stone"),
      descriptor("minecraft:dirt"),
      descriptor("custom:new_block"),
    ]),
    colorSource: verifiedSource,
  });
  library.startDiscovery();
  const discovery = library.runDiscoveryToCompletion();
  assert.equal(discovery.done, true);

  const eligible = eligibleCandidatesFromLibrary(library);
  assert.deepEqual(eligible.map((entry) => entry.id), ["minecraft:dirt", "minecraft:stone"]);
  const nearest = selectNearestCandidate(
    eligible,
    [0.5, 0, 0],
    0.1,
  );
  assert.equal(nearest.id, "minecraft:stone");

  // An unverified block that is closer is never considered by colour math.
  assert.equal(library.getBlockRecord("custom:new_block").colorStatus, "color_unverified");
  assert.equal(
    selectNearestCandidate(
      library.getColorCandidates(),
      [0.5, 0, 0],
      0.1,
    ).id,
    "minecraft:stone",
  );

  // Once unavailable, verified entries leave the candidate pool too.
  library.registry.applyDiscovery({
    descriptors: [descriptor("custom:new_block")],
    errors: [],
  });
  assert.deepEqual(
    eligibleCandidatesFromLibrary(library).map((entry) => entry.id),
    [],
  );
  assert.throws(() => eligibleCandidatesFromLibrary(undefined), TypeError);
});

test("runtime registry keeps discovered blocks separate from the immutable verified palette", () => {
  const before = PALETTE_ENTRIES.map((entry) => entry.id);
  const library = new BlockLibrary({
    provider: providerFor([
      descriptor("minecraft:stone"),
      descriptor("custom:new_block"),
    ]),
    colorSource: createPaletteColorSource(),
  });
  library.startDiscovery();
  library.runDiscoveryToCompletion();

  const catalogue = library.getCatalogue({ includeUnavailable: true });
  const stone = catalogue.find((entry) => entry.id === "minecraft:stone");
  const discovered = catalogue.find((entry) => entry.id === "custom:new_block");
  assert.ok(stone);
  assert.ok(discovered);
  assert.equal(stone.colorStatus, "color_verified");
  assert.equal(stone.colorIndicator, "verified");
  assert.equal(discovered.colorStatus, "color_unverified");
  assert.equal(discovered.colorIndicator, "unverified");
  assert.equal(discovered.metadataVerified, false);

  assert.deepEqual(
    library.getColorCandidates().map((entry) => entry.id),
    ["minecraft:stone"],
  );
  assert.equal(
    library.getColorCandidates().some((entry) => entry.id === "custom:new_block"),
    false,
  );
  // Runtime discovery must not mutate or extend the bundled database.
  assert.deepEqual(PALETTE_ENTRIES.map((entry) => entry.id), before);
  assert.equal(PALETTE_ENTRIES.length, 221);
});
