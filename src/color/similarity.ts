/**
 * Similar-block suggestions using explainable Oklab distance and texture
 * variance preference. Pure module: candidates must already be verified
 * colour candidates from the registry-aware palette layer.
 */
import { normalizeBlockId } from "../blocks/types.js";
import {
  COLOR_WEIGHT_VARIANCE,
  rankColorCandidates,
  scoreColorCandidate,
  type ScoredCandidate,
} from "./palette.js";

export interface SimilarityOptions {
  readonly limit?: number;
  readonly varianceWeight?: number;
}

export interface SimilaritySuccess {
  readonly ok: true;
  readonly targetId: string;
  readonly varianceWeight: number;
  readonly suggestions: readonly ScoredCandidate[];
}

export interface SimilarityFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type SimilarityResult = SimilaritySuccess | SimilarityFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readOptions(options: unknown): { readonly limit?: number; readonly varianceWeight: number } {
  if (options === undefined) {
    return { varianceWeight: COLOR_WEIGHT_VARIANCE };
  }
  if (!isPlainObject(options)) {
    throw new TypeError("Similarity options must be an object");
  }
  const weight = options.varianceWeight;
  let varianceWeight: number = COLOR_WEIGHT_VARIANCE;
  if (weight !== undefined) {
    if (!isFiniteNumber(weight) || weight < 0) {
      throw new RangeError("varianceWeight must be a finite non-negative number");
    }
    varianceWeight = weight;
  }
  const limit = options.limit;
  if (limit !== undefined) {
    if (!isFiniteNumber(limit) || !Number.isInteger(limit) || limit < 0) {
      throw new RangeError("limit must be a non-negative integer");
    }
    return { limit, varianceWeight };
  }
  return { varianceWeight };
}

/**
 * Finds Oklab nearest neighbours for a target candidate, excluding the target
 * itself. Every suggestion exposes colorDistance, varianceDifference,
 * variancePenalty and the total score.
 */
export function findSimilarBlocks(
  candidates: unknown,
  targetId: unknown,
  options: SimilarityOptions = {},
): SimilarityResult {
  if (!Array.isArray(candidates)) {
    throw new TypeError("Similarity candidates must be an array");
  }
  const { limit, varianceWeight } = readOptions(options);
  const canonical = normalizeBlockId(targetId);
  const displayId = typeof targetId === "string" ? targetId : String(targetId);

  let target: (typeof candidates)[number] | undefined;
  if (canonical !== undefined) {
    target = candidates.find(
      (candidate) =>
        isPlainObject(candidate) &&
        typeof candidate.id === "string" &&
        candidate.id === canonical,
    ) as (typeof candidates)[number] | undefined;
  }
  if (target === undefined) {
    return Object.freeze({
      ok: false as const,
      code: "target_not_eligible",
      message: `Target ${displayId} is not an eligible verified colour candidate`,
    });
  }

  // Validate the target's colour record without producing a self suggestion.
  scoreColorCandidate(target, target.color?.oklab, target.color?.variance, {
    varianceWeight,
  });

  const others = candidates.filter(
    (candidate) =>
      !(
        isPlainObject(candidate) &&
        typeof candidate.id === "string" &&
        candidate.id === target.id
      ),
  );
  const ranked = rankColorCandidates(others, target.color?.oklab, target.color?.variance, {
    varianceWeight,
  });
  const suggestions = limit === undefined ? ranked : ranked.slice(0, limit);
  return Object.freeze({
    ok: true as const,
    targetId: target.id,
    varianceWeight,
    suggestions: Object.freeze([...suggestions]),
  });
}

export function similarBlockSuggestions(
  candidates: unknown,
  targetId: unknown,
  options: SimilarityOptions = {},
): readonly ScoredCandidate[] {
  const result = findSimilarBlocks(candidates, targetId, options);
  return result.ok ? result.suggestions : Object.freeze([]);
}
