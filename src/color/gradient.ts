/**
 * Oklab gradient target generation and unique candidate selection.
 * Pure module: candidates are verified colour candidates supplied by the
 * registry-aware palette layer. Interpolation happens in Oklab, never in RGB.
 */
import type { ColorCandidate } from "../blocks/types.js";
import { lerpOklab } from "./oklab.js";
import {
  COLOR_WEIGHT_VARIANCE,
  selectNearestCandidate,
  type ScoredCandidate,
} from "./palette.js";
import type { Oklab } from "./types.js";

interface ColorPoint {
  readonly oklab: Oklab;
  readonly variance: number;
}

export interface GradientTarget {
  readonly t: number;
  readonly oklab: Oklab;
  readonly variance: number;
}

export interface GradientStep extends ScoredCandidate {
  readonly index: number;
  readonly targetLab: Oklab;
  readonly targetVariance: number;
}

export interface GradientSuccess {
  readonly ok: true;
  readonly requestedSteps: number;
  readonly actualSteps: number;
  readonly steps: readonly GradientStep[];
  readonly shortage?: number;
  readonly warning?: string;
}

export interface GradientFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type GradientResult = GradientSuccess | GradientFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readColorPoint(value: unknown, label: string): ColorPoint {
  if (!isPlainObject(value)) {
    throw new RangeError(`${label} must be a colour record`);
  }
  const lab = value.oklab;
  if (!Array.isArray(lab) || lab.length !== 3) {
    throw new RangeError(`${label}.oklab must be three finite numbers`);
  }
  const l = lab[0];
  const a = lab[1];
  const b = lab[2];
  if (!isFiniteNumber(l) || !isFiniteNumber(a) || !isFiniteNumber(b)) {
    throw new RangeError(`${label}.oklab must be three finite numbers`);
  }
  const variance = value.variance;
  if (!isFiniteNumber(variance) || variance < 0 || variance > 1) {
    throw new RangeError(`${label}.variance must be a finite number in [0, 1]`);
  }
  return {
    oklab: [l, a, b],
    variance,
  };
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/**
 * Interpolates a colour target at normalized position t. Oklab and texture
 * variance are both linearly interpolated; t is clamped to [0, 1].
 */
export function evaluateGradientTarget(
  startColor: unknown,
  endColor: unknown,
  t: unknown,
): GradientTarget {
  const start = readColorPoint(startColor, "startColor");
  const end = readColorPoint(endColor, "endColor");
  if (!isFiniteNumber(t)) {
    throw new RangeError("Gradient position t must be a finite number");
  }
  const position = clamp01(t);
  return Object.freeze({
    t: position,
    oklab: Object.freeze(lerpOklab(start.oklab, end.oklab, position)) as Oklab,
    variance: start.variance + (end.variance - start.variance) * position,
  });
}

interface ParsedRequest {
  readonly stops: readonly string[];
  readonly steps: number;
  readonly varianceWeight: number;
}

function parseRequest(request: unknown): ParsedRequest | GradientFailure {
  if (!isPlainObject(request)) {
    return Object.freeze({
      ok: false as const,
      code: "invalid_request",
      message: "Gradient request must be an object",
    });
  }
  const steps = request.steps;
  if (!isFiniteNumber(steps) || !Number.isInteger(steps) || steps <= 0) {
    return Object.freeze({
      ok: false as const,
      code: "invalid_steps",
      message: "Gradient step count must be a positive integer",
    });
  }
  const rawStops = request.stops;
  if (
    !Array.isArray(rawStops) ||
    (rawStops.length !== 2 && rawStops.length !== 3) ||
    !rawStops.every((stop) => typeof stop === "string" && stop.length > 0)
  ) {
    return Object.freeze({
      ok: false as const,
      code: "invalid_stops",
      message: "Gradient requires two or three non-empty stop identifiers",
    });
  }
  const rawWeight = request.varianceWeight;
  let varianceWeight: number = COLOR_WEIGHT_VARIANCE;
  if (rawWeight !== undefined) {
    if (!isFiniteNumber(rawWeight) || rawWeight < 0) {
      throw new RangeError("varianceWeight must be a finite non-negative number");
    }
    varianceWeight = rawWeight;
  }
  return {
    stops: Object.freeze([...rawStops] as string[]),
    steps,
    varianceWeight,
  };
}

function isFailure(value: ParsedRequest | GradientFailure): value is GradientFailure {
  return "ok" in value && value.ok === false;
}

function readCandidates(candidates: unknown): readonly ColorCandidate[] {
  if (!Array.isArray(candidates)) {
    throw new TypeError("Gradient candidates must be an array");
  }
  return candidates as readonly ColorCandidate[];
}

function resolveStops(
  stops: readonly string[],
  candidates: readonly ColorCandidate[],
): readonly ColorCandidate[] | GradientFailure {
  const byId = new Map<string, ColorCandidate>();
  for (const candidate of candidates) {
    if (!isPlainObject(candidate) || typeof candidate.id !== "string") {
      throw new TypeError("Gradient candidates must have string ids");
    }
    if (!byId.has(candidate.id)) {
      byId.set(candidate.id, candidate);
    }
  }
  const resolved: ColorCandidate[] = [];
  for (const stop of stops) {
    const candidate = byId.get(stop);
    if (candidate === undefined) {
      return Object.freeze({
        ok: false as const,
        code: "stop_not_eligible",
        message: `Gradient stop ${stop} is not an eligible colour candidate`,
      });
    }
    resolved.push(candidate);
  }
  return Object.freeze(resolved);
}

/**
 * Piecewise target at t across two or three stops. Three-stop gradients use
 * the first segment for t in [0, 0.5] and the second for t in (0.5, 1].
 */
function targetAt(stops: readonly ColorPoint[], t: number): GradientTarget {
  if (stops.length === 2) {
    const start = stops[0];
    const end = stops[1];
    if (start === undefined || end === undefined) {
      throw new RangeError("Gradient requires two stops");
    }
    const target = evaluateGradientTarget(start, end, t);
    return target;
  }
  const first = stops[0];
  const middle = stops[1];
  const last = stops[2];
  if (first === undefined || middle === undefined || last === undefined) {
    throw new RangeError("Gradient requires three stops");
  }
  if (t <= 0.5) {
    return evaluateGradientTarget(first, middle, t * 2);
  }
  return evaluateGradientTarget(middle, last, (t - 0.5) * 2);
}

/**
 * Generates a deterministic ordered gradient palette. For each target it
 * greedily chooses the lowest-score unused candidate (lexical id tie-break).
 * A shortage returns the actual unique count with a warning and never
 * duplicates or fabricates entries.
 */
export function generateGradientSuggestedPalette(
  candidates: unknown,
  request: unknown,
): GradientResult {
  const parsed = parseRequest(request);
  if (isFailure(parsed)) {
    return parsed;
  }
  const list = readCandidates(candidates);
  const resolved = resolveStops(parsed.stops, list);
  if ("ok" in resolved && resolved.ok === false) {
    return resolved;
  }
  const stopCandidates = resolved as readonly ColorCandidate[];
  const stopPoints: ColorPoint[] = stopCandidates.map((candidate) =>
    Object.freeze({
      oklab: candidate.color.oklab,
      variance: candidate.color.variance,
    }),
  );

  const uniqueIds = new Set<string>();
  for (const candidate of list) {
    uniqueIds.add(candidate.id);
  }
  const requestedSteps = parsed.steps;
  const actualSteps = Math.min(requestedSteps, uniqueIds.size);

  const steps: GradientStep[] = [];
  const used = new Set<string>();
  for (let index = 0; index < actualSteps; index += 1) {
    const t = actualSteps === 1 ? 0 : index / (actualSteps - 1);
    const target = targetAt(stopPoints, t);
    const remaining = list.filter((candidate) => !used.has(candidate.id));
    const chosen = selectNearestCandidate(remaining, target.oklab, target.variance, {
      varianceWeight: parsed.varianceWeight,
    });
    if (chosen === undefined) {
      break;
    }
    used.add(chosen.id);
    steps.push(
      Object.freeze({
        ...chosen,
        index,
        targetLab: Object.freeze([...target.oklab]) as Oklab,
        targetVariance: target.variance,
      }),
    );
  }

  const shortage = requestedSteps - steps.length;
  if (shortage > 0) {
    return Object.freeze({
      ok: true,
      requestedSteps,
      actualSteps: steps.length,
      steps: Object.freeze(steps),
      shortage,
      warning: `Gradient requested ${requestedSteps} steps but only ${steps.length} unique eligible blocks are available (shortage ${shortage}); no entries were duplicated.`,
    });
  }
  return Object.freeze({
    ok: true,
    requestedSteps,
    actualSteps: steps.length,
    steps: Object.freeze(steps),
  });
}
