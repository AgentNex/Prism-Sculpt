/**
 * Ambient-occlusion / crevice shading with unknown-neighbour safety.
 * Pure module: neighbour inspections are plain structural data supplied by the
 * adapter; unknown or unloaded samples are never treated as air.
 */
import { DEFAULT_AO_SETTINGS, type Oklab } from "./types.js";
import { selectNearestCandidate, type ScoredCandidate } from "./palette.js";
import type { ColorCandidate } from "../blocks/types.js";

export { DEFAULT_AO_SETTINGS };

export type NeighborSampleState = "solid" | "air" | "unknown";

export interface AoNeighborOffset {
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly weight: number;
}

/** Six cardinal neighbours, each with equal documented weight 1. */
export const AO_NEIGHBOR_OFFSETS: readonly AoNeighborOffset[] = Object.freeze([
  Object.freeze({ dx: -1, dy: 0, dz: 0, weight: 1 }),
  Object.freeze({ dx: 1, dy: 0, dz: 0, weight: 1 }),
  Object.freeze({ dx: 0, dy: -1, dz: 0, weight: 1 }),
  Object.freeze({ dx: 0, dy: 1, dz: 0, weight: 1 }),
  Object.freeze({ dx: 0, dy: 0, dz: -1, weight: 1 }),
  Object.freeze({ dx: 0, dy: 0, dz: 1, weight: 1 }),
]);

export interface AoNeighborSample {
  readonly state: NeighborSampleState;
  readonly weight?: number;
  readonly offset?: AoNeighborOffset;
}

export interface AoComputation {
  readonly valid: boolean;
  readonly occlusion: number;
  readonly exposure: number;
  readonly validWeight: number;
  readonly totalWeight: number;
  readonly solidWeight: number;
}

export interface AoSettings {
  readonly occlusionWeight: number;
  readonly ridgeWeight: number;
  readonly ridgeThreshold: number;
}

export interface AoLightnessSuccess {
  readonly ok: true;
  readonly oklab: Oklab;
  readonly occlusion: number;
  readonly exposure: number;
  readonly preserved: boolean;
  readonly valid: boolean;
  readonly validWeight: number;
  readonly totalWeight: number;
}

export interface AoLightnessFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type AoLightnessResult = AoLightnessSuccess | AoLightnessFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function readState(value: unknown): NeighborSampleState | undefined {
  return value === "solid" || value === "air" || value === "unknown" ? value : undefined;
}

function readWeight(sample: unknown): number | undefined {
  if (!isPlainObject(sample)) {
    return undefined;
  }
  const direct = sample.weight;
  if (direct !== undefined) {
    return isFiniteNumber(direct) && direct > 0 ? direct : undefined;
  }
  const offset = sample.offset;
  if (isPlainObject(offset)) {
    const offsetWeight = offset.weight;
    if (offsetWeight !== undefined) {
      return isFiniteNumber(offsetWeight) && offsetWeight > 0 ? offsetWeight : undefined;
    }
  }
  return 1;
}

/**
 * O = sum(w_j * occupied_j) / sum(w_j), excluding unknown samples from both
 * numerator and denominator. totalWeight includes unknown samples so callers
 * can see how much of the neighbourhood was unreadable.
 */
export function computeAmbientOcclusion(
  samples: unknown,
  ridgeThreshold: number = DEFAULT_AO_SETTINGS.ridgeThreshold,
): AoComputation {
  if (!Array.isArray(samples)) {
    return Object.freeze({
      valid: false,
      occlusion: 0,
      exposure: 0,
      validWeight: 0,
      totalWeight: 0,
      solidWeight: 0,
    });
  }
  const threshold = clamp01(ridgeThreshold);
  let validWeight = 0;
  let totalWeight = 0;
  let solidWeight = 0;
  for (const sample of samples) {
    const weight = readWeight(sample);
    if (weight === undefined) {
      continue;
    }
    totalWeight += weight;
    const state = isPlainObject(sample) ? readState(sample.state) : undefined;
    if (state === "solid") {
      validWeight += weight;
      solidWeight += weight;
    } else if (state === "air") {
      validWeight += weight;
    }
    // Unknown (or unrecognized) states contribute only to totalWeight.
  }
  const occlusion = validWeight > 0 ? solidWeight / validWeight : 0;
  const exposure = validWeight > 0 ? Math.max(0, 1 - occlusion - threshold) : 0;
  return Object.freeze({
    valid: validWeight > 0,
    occlusion,
    exposure,
    validWeight,
    totalWeight,
    solidWeight,
  });
}

function fail(code: string, message: string): AoLightnessFailure {
  return Object.freeze({ ok: false as const, code, message });
}

function readSettings(value: unknown): AoSettings | AoLightnessFailure {
  if (!isPlainObject(value)) {
    return fail("invalid_settings", "AO settings must be an object");
  }
  const occlusionWeight = value.occlusionWeight;
  const ridgeWeight = value.ridgeWeight;
  const ridgeThreshold = value.ridgeThreshold;
  if (!isFiniteNumber(occlusionWeight) || occlusionWeight < 0) {
    return fail("invalid_settings", "occlusionWeight must be a finite non-negative number");
  }
  if (!isFiniteNumber(ridgeWeight) || ridgeWeight < 0) {
    return fail("invalid_settings", "ridgeWeight must be a finite non-negative number");
  }
  if (!isFiniteNumber(ridgeThreshold) || ridgeThreshold < 0 || ridgeThreshold > 1) {
    return fail("invalid_settings", "ridgeThreshold must be a finite number in [0, 1]");
  }
  return { occlusionWeight, ridgeWeight, ridgeThreshold };
}

function isFailure(value: AoSettings | AoLightnessFailure): value is AoLightnessFailure {
  return "ok" in value && value.ok === false;
}

/**
 * L' = clamp(L - k_occlusion * O + k_ridge * E, 0, 1), with
 * E = max(0, 1 - O - ridgeThreshold). If no neighbour sample is known, the
 * original lightness and chroma are preserved exactly.
 */
export function shadeOklabLightness(
  lab: unknown,
  samples: unknown,
  settings: unknown = DEFAULT_AO_SETTINGS,
): AoLightnessResult {
  if (
    !Array.isArray(lab) ||
    lab.length !== 3 ||
    !isFiniteNumber(lab[0]) ||
    !isFiniteNumber(lab[1]) ||
    !isFiniteNumber(lab[2])
  ) {
    return fail("invalid_lab", "Oklab input must be three finite numbers");
  }
  const parsedSettings = readSettings(settings);
  if (isFailure(parsedSettings)) {
    return parsedSettings;
  }
  if (!Array.isArray(samples)) {
    return fail("invalid_samples", "AO samples must be an array");
  }
  for (const sample of samples) {
    if (!isPlainObject(sample)) {
      return fail("invalid_sample", "AO sample must be an object");
    }
    if (readState(sample.state) === undefined) {
      return fail("invalid_sample", "AO sample state must be solid, air or unknown");
    }
  }

  const ao = computeAmbientOcclusion(samples, parsedSettings.ridgeThreshold);
  if (!ao.valid) {
    return Object.freeze({
      ok: true as const,
      oklab: Object.freeze([lab[0], lab[1], lab[2]]) as Oklab,
      occlusion: 0,
      exposure: 0,
      preserved: true,
      valid: false,
      validWeight: ao.validWeight,
      totalWeight: ao.totalWeight,
    });
  }
  const lightness = clamp01(
    lab[0] -
      parsedSettings.occlusionWeight * ao.occlusion +
      parsedSettings.ridgeWeight * ao.exposure,
  );
  return Object.freeze({
    ok: true as const,
    oklab: Object.freeze([lightness, lab[1], lab[2]]) as Oklab,
    occlusion: ao.occlusion,
    exposure: ao.exposure,
    preserved: false,
    valid: true,
    validWeight: ao.validWeight,
    totalWeight: ao.totalWeight,
  });
}

/**
 * Maps one adapter block inspection into a neighbour sample state. Only a
 * known non-air, non-liquid block is occupied; liquids and every uncertain
 * status are unknown. Air is air only when explicitly reported.
 */
export function mapInspectionToNeighborSample(
  inspection: unknown,
): NeighborSampleState {
  if (!isPlainObject(inspection)) {
    return "unknown";
  }
  const status = inspection.status;
  if (status === "air") {
    return "air";
  }
  if (status === "block") {
    if (inspection.isAir === true) {
      return "air";
    }
    if (
      inspection.isAir === false &&
      inspection.isLiquid === false &&
      typeof inspection.typeId === "string"
    ) {
      return "solid";
    }
    return "unknown";
  }
  return "unknown";
}

/**
 * Shades a target colour and remaps the result to the nearest eligible
 * verified candidate. Returns undefined when no candidate is available.
 */
export function shadeAndRemapToCandidates(
  candidates: readonly ColorCandidate[],
  lab: unknown,
  samples: unknown,
  settings: unknown = DEFAULT_AO_SETTINGS,
  options: { readonly varianceWeight?: number; readonly targetVariance?: number } = {},
): (ScoredCandidate & { readonly shadedLab: Oklab }) | undefined {
  const shaded = shadeOklabLightness(lab, samples, settings);
  if (!shaded.ok) {
    return undefined;
  }
  const targetVariance = options.targetVariance ?? 0;
  const selected = selectNearestCandidate(
    candidates,
    shaded.oklab,
    targetVariance,
    options.varianceWeight !== undefined
      ? { varianceWeight: options.varianceWeight }
      : undefined,
  );
  if (selected === undefined) {
    return undefined;
  }
  return Object.freeze({ ...selected, shadedLab: shaded.oklab });
}
