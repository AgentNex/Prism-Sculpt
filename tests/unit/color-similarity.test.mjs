import test from "node:test";
import assert from "node:assert/strict";

import {
  findSimilarBlocks,
  similarBlockSuggestions,
} from "../../build/test/color/similarity.js";
import { candidate } from "./color-test-helpers.mjs";

function sampleCandidates() {
  return [
    candidate("minecraft:target", [0.5, 0.1, -0.05], 0.2),
    candidate("minecraft:rough_exact", [0.5, 0.1, -0.05], 0.9),
    candidate("minecraft:smooth_near", [0.56, 0.1, -0.05], 0.2),
    candidate("minecraft:other_near", [0.53, 0.12, -0.04], 0.25),
    candidate("minecraft:far", [0.8, -0.3, 0.3], 0.05),
  ];
}

test("similar-block suggestions are explainable, sorted, exclude self, and respect limit", () => {
  const candidates = sampleCandidates();
  const result = findSimilarBlocks(candidates, "minecraft:target", { limit: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.targetId, "minecraft:target");
  assert.equal(result.suggestions.length, 3);
  assert.ok(result.suggestions.every((entry) => entry.id !== "minecraft:target"));
  for (const suggestion of result.suggestions) {
    assert.equal(typeof suggestion.colorDistance, "number");
    assert.equal(typeof suggestion.varianceDifference, "number");
    assert.equal(typeof suggestion.variancePenalty, "number");
    assert.equal(typeof suggestion.score, "number");
    assert.ok(Math.abs(suggestion.varianceDifference) >= 0);
    assert.ok(
      Math.abs(
        suggestion.score -
          (suggestion.colorDistance + suggestion.variancePenalty),
      ) < 1e-12,
    );
    assert.ok(
      Math.abs(
        suggestion.variancePenalty -
          suggestion.varianceDifference * result.varianceWeight,
      ) < 1e-12,
    );
  }
  for (let index = 1; index < result.suggestions.length; index += 1) {
    const previous = result.suggestions[index - 1];
    const current = result.suggestions[index];
    assert.ok(
      previous.score < current.score ||
        (previous.score === current.score && previous.id < current.id),
      "suggestions must be sorted by score then lexical id",
    );
  }
  // Exact colour wins at the default variance weight even with rougher texture.
  assert.equal(result.suggestions[0].id, "minecraft:rough_exact");

  const all = similarBlockSuggestions(candidates, "minecraft:target");
  assert.equal(all.length, 4);
  const none = findSimilarBlocks(candidates, "minecraft:target", { limit: 0 });
  assert.equal(none.ok, true);
  assert.deepEqual(none.suggestions, []);
  assert.throws(() => findSimilarBlocks(candidates, "minecraft:target", { limit: -1 }), RangeError);
  assert.throws(() => findSimilarBlocks(candidates, "minecraft:target", { limit: 1.5 }), RangeError);
});

test("variance preference changes ranking predictably and unverified targets are rejected", () => {
  const candidates = sampleCandidates();
  const lowWeight = findSimilarBlocks(candidates, "minecraft:target", {
    varianceWeight: 0.05,
    limit: 2,
  });
  assert.equal(lowWeight.ok, true);
  assert.equal(lowWeight.suggestions[0].id, "minecraft:rough_exact");
  const highWeight = findSimilarBlocks(candidates, "minecraft:target", {
    varianceWeight: 0.8,
    limit: 2,
  });
  assert.equal(highWeight.ok, true);
  assert.equal(highWeight.suggestions[0].id, "minecraft:smooth_near");
  assert.notEqual(highWeight.suggestions[0].id, lowWeight.suggestions[0].id);

  const missing = findSimilarBlocks(candidates, "custom:not_in_candidates");
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "target_not_eligible");
  assert.match(missing.message, /custom:not_in_candidates/);
  assert.throws(
    () => findSimilarBlocks(candidates, "minecraft:target", { varianceWeight: Number.NaN }),
    RangeError,
  );
  // A unverified block absent from eligible candidates can never be suggested.
  assert.equal(
    findSimilarBlocks(candidates, "minecraft:target").suggestions.some(
      (entry) => entry.id === "custom:unverified",
    ),
    false,
  );
});
