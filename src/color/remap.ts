/**
 * HSV / brightness / contrast selection remapping. Pure module: transforms go
 * through the single documented HSV formula, then Oklab scoring picks from
 * verified colour candidates only.
 */
import { normalizeBlockId, type ColorCandidate } from "../blocks/types.js";
import {
  transformHsvToOklab,
  type HsvAdjustment,
} from "./hsv.js";
import {
  COLOR_WEIGHT_VARIANCE,
  rankColorCandidates,
  type ScoredCandidate,
} from "./palette.js";
import type { Hsv, Oklab } from "./types.js";

export interface HsvRemapRequest {
  readonly inputHsv: unknown;
  readonly adjustment: unknown;
  readonly targetVariance?: number;
  readonly varianceWeight?: number;
  readonly limit?: number;
}

export interface HsvRemapSuccess {
  readonly ok: true;
  readonly rgb: readonly [number, number, number];
  readonly hsv: Hsv;
  readonly oklab: Oklab;
  readonly targetVariance: number;
  readonly varianceWeight: number;
  readonly selected: ScoredCandidate;
  readonly suggestions: readonly ScoredCandidate[];
}

export interface HsvRemapFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type HsvRemapResult = HsvRemapSuccess | HsvRemapFailure;

export interface HsvRemapOptions {
  readonly varianceWeight?: number;
  readonly limit?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readTargetVariance(value: unknown): number {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    throw new RangeError("targetVariance must be a finite number in [0, 1]");
  }
  return value;
}

function readVarianceWeight(value: unknown): number {
  if (value === undefined) {
    return COLOR_WEIGHT_VARIANCE;
  }
  if (!isFiniteNumber(value) || value < 0) {
    throw new RangeError("varianceWeight must be a finite non-negative number");
  }
  return value;
}

function readLimit(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isFiniteNumber(value) || !Number.isInteger(value) || value < 0) {
    throw new RangeError("limit must be a non-negative integer");
  }
  return value;
}

function failure(code: string, message: string): HsvRemapFailure {
  return Object.freeze({ ok: false as const, code, message });
}

/**
 * Applies the documented HSV transform and ranks verified candidates by
 * Oklab distance plus variance penalty. The selected candidate is always the
 * best ranked one; `limit` only truncates the returned suggestion list.
 */
export function remapHsvToCandidates(
  candidates: unknown,
  request: HsvRemapRequest,
): HsvRemapResult {
  if (!Array.isArray(candidates)) {
    throw new TypeError("HSV remap candidates must be an array");
  }
  if (!isPlainObject(request)) {
    return failure("invalid_request", "HSV remap request must be an object");
  }
  const transformed = transformHsvToOklab(request.inputHsv, request.adjustment);
  if (!transformed.ok) {
    return failure(transformed.code, transformed.message);
  }
  const targetVariance = readTargetVariance(request.targetVariance ?? 0);
  const varianceWeight = readVarianceWeight(request.varianceWeight);
  const limit = readLimit(request.limit);

  const ranked = rankColorCandidates(candidates, transformed.oklab, targetVariance, {
    varianceWeight,
  });
  const selected = ranked[0];
  if (selected === undefined) {
    return failure(
      "no_eligible_candidate",
      "No eligible verified colour candidate exists for the transformed HSV value",
    );
  }
  const suggestions = limit === undefined ? ranked : ranked.slice(0, limit);
  return Object.freeze({
    ok: true as const,
    rgb: Object.freeze([...transformed.rgb]) as readonly [number, number, number],
    hsv: transformed.hsv,
    oklab: Object.freeze([...transformed.oklab]) as Oklab,
    targetVariance,
    varianceWeight,
    selected,
    suggestions: Object.freeze([...suggestions]),
  });
}

/**
 * Remaps the HSV of a verified source candidate. The source's measured
 * variance is used as the target variance; unverified or absent targets are
 * rejected rather than guessed.
 */
export function remapVerifiedHsvCandidates(
  candidates: unknown,
  targetId: unknown,
  adjustment: HsvAdjustment,
  options: HsvRemapOptions = {},
): HsvRemapResult {
  if (!Array.isArray(candidates)) {
    throw new TypeError("HSV remap candidates must be an array");
  }
  const canonical = normalizeBlockId(targetId);
  const displayId = typeof targetId === "string" ? targetId : String(targetId);
  const target =
    canonical === undefined
      ? undefined
      : (candidates.find(
          (candidate) =>
            isPlainObject(candidate) &&
            typeof candidate.id === "string" &&
            candidate.id === canonical,
        ) as ColorCandidate | undefined);
  if (target === undefined) {
    return failure(
      "target_not_eligible",
      `Target ${displayId} is not an eligible verified colour candidate`,
    );
  }
  const request: HsvRemapRequest = {
    inputHsv: target.color.hsv,
    adjustment,
    targetVariance: target.color.variance,
    ...(options.varianceWeight !== undefined
      ? { varianceWeight: options.varianceWeight }
      : {}),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  };
  return remapHsvToCandidates(candidates, request);
}
