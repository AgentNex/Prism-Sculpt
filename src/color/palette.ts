/**
 * Registry-aware colour candidate scoring and verified palette bridging.
 * Pure module: no Minecraft imports. Colour candidates come from the runtime
 * registry's verified colour source; the generated palette database is never
 * mutated or treated as the list of available blocks.
 */
import {
  createVerifiedColorSource,
  normalizeBlockId,
  type ColorCandidate,
  type ColorCandidateOptions,
  type VerifiedColorSource,
} from "../blocks/types.js";
import { hsvToRgb } from "./hsv.js";
import { oklabDistance } from "./oklab.js";
import {
  PALETTE_ENTRIES,
  PALETTE_METADATA,
  PALETTE_OUTPUT_SHA256,
  PALETTE_SCHEMA_VERSION,
  type GeneratedPaletteEntry,
  type PaletteMetadata,
} from "./palette_db.js";
import { ALL_PALETTE_FLAGS, COLOR_WEIGHT_VARIANCE, type Oklab } from "./types.js";

export {
  PALETTE_ENTRIES,
  PALETTE_METADATA,
  PALETTE_OUTPUT_SHA256,
  PALETTE_SCHEMA_VERSION,
};
export { COLOR_WEIGHT_VARIANCE };
export type { GeneratedPaletteEntry, PaletteMetadata };

const ALLOWED_ENTRY_KEYS: ReadonlySet<string> = new Set([
  "id",
  "lab",
  "hsv",
  "v",
  "flags",
  "familyKey",
  "stateKeys",
]);

function compareIds(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isFiniteTriple(value: unknown): value is readonly [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    isFiniteNumber(value[0]) &&
    isFiniteNumber(value[1]) &&
    isFiniteNumber(value[2])
  );
}

export interface PaletteValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

/**
 * Validates generated palette entries and their metadata for schema version,
 * count, ordering, duplicate IDs, coordinate ranges, flags and optional
 * metadata fields. Returns every problem found instead of stopping at the
 * first one.
 */
export function validateGeneratedPaletteEntries(
  entries: unknown,
  metadata: unknown,
): PaletteValidationResult {
  const errors: string[] = [];

  if (!isPlainObject(metadata)) {
    errors.push("metadata must be an object");
  } else {
    if (metadata.schemaVersion !== PALETTE_SCHEMA_VERSION) {
      errors.push(`metadata.schemaVersion must be ${PALETTE_SCHEMA_VERSION}`);
    }
    const entryCount = metadata.entryCount;
    if (!isFiniteNumber(entryCount) || !Number.isInteger(entryCount) || entryCount < 0) {
      errors.push("metadata.entryCount must be a non-negative integer");
    }
    const targetEntries = metadata.targetEntries;
    if (
      !isFiniteNumber(targetEntries) ||
      !Number.isInteger(targetEntries) ||
      targetEntries < 0
    ) {
      errors.push("metadata.targetEntries must be a non-negative integer");
    }
    const shortfall = metadata.shortfall;
    if (!isFiniteNumber(shortfall) || !Number.isInteger(shortfall) || shortfall < 0) {
      errors.push("metadata.shortfall must be a non-negative integer");
    }
    if (
      isFiniteNumber(entryCount) &&
      isFiniteNumber(targetEntries) &&
      isFiniteNumber(shortfall) &&
      targetEntries - entryCount !== shortfall
    ) {
      errors.push("metadata.shortfall must equal targetEntries - entryCount");
    }
    for (const field of [
      "shortfallReason",
      "source",
      "sourceUrl",
      "sourceVersion",
      "extractionDate",
      "license",
      "usageNotes",
      "measurementMethod",
    ] as const) {
      if (typeof metadata[field] !== "string" || (metadata[field] as string).length === 0) {
        errors.push(`metadata.${field} must be a non-empty string`);
      }
    }
    if (!isPlainObject(metadata.transformationParameters)) {
      errors.push("metadata.transformationParameters must be an object");
    }
    if (!isPlainObject(metadata.flags)) {
      errors.push("metadata.flags must be an object");
    }
  }

  if (!Array.isArray(entries)) {
    errors.push("entries must be an array");
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }

  if (isPlainObject(metadata) && isFiniteNumber(metadata.entryCount)) {
    if (entries.length !== metadata.entryCount) {
      errors.push("metadata.entryCount must equal the number of entries");
    }
  }

  let previousId: string | undefined;
  const seenIds = new Set<string>();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const prefix = `entries[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${prefix} must be an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_ENTRY_KEYS.has(key)) {
        errors.push(`${prefix} has unexpected key ${key}`);
      }
    }
    const id = entry.id;
    if (typeof id !== "string") {
      errors.push(`${prefix}.id must be a string`);
    } else {
      const canonical = normalizeBlockId(id);
      if (canonical === undefined || canonical !== id) {
        errors.push(`${prefix}.id must be a canonical lowercase block identifier`);
      }
      if (seenIds.has(id)) {
        errors.push(`${prefix}.id duplicates ${id}`);
      }
      if (previousId !== undefined && compareIds(previousId, id) >= 0) {
        errors.push(`${prefix}.id is not in strictly ascending order`);
      }
      seenIds.add(id);
      previousId = id;
    }

    const lab = entry.lab;
    if (!isFiniteTriple(lab)) {
      errors.push(`${prefix}.lab must be three finite numbers`);
    } else {
      if (lab[0] < 0 || lab[0] > 1) {
        errors.push(`${prefix}.lab[0] must be in [0, 1]`);
      }
      if (lab[1] < -1 || lab[1] > 1 || lab[2] < -1 || lab[2] > 1) {
        errors.push(`${prefix}.lab chroma components must be in [-1, 1]`);
      }
    }

    const hsv = entry.hsv;
    if (!isFiniteTriple(hsv)) {
      errors.push(`${prefix}.hsv must be three finite numbers`);
    } else {
      if (hsv[0] < 0 || hsv[0] >= 360) {
        errors.push(`${prefix}.hsv[0] must be in [0, 360)`);
      }
      if (hsv[1] < 0 || hsv[1] > 1) {
        errors.push(`${prefix}.hsv[1] must be in [0, 1]`);
      }
      if (hsv[2] < 0 || hsv[2] > 1) {
        errors.push(`${prefix}.hsv[2] must be in [0, 1]`);
      }
    }

    const variance = entry.v;
    if (!isFiniteNumber(variance) || variance < 0 || variance > 1) {
      errors.push(`${prefix}.v must be in [0, 1]`);
    }

    const flags = entry.flags;
    if (
      !isFiniteNumber(flags) ||
      !Number.isInteger(flags) ||
      flags < 0 ||
      (flags & ~ALL_PALETTE_FLAGS) !== 0
    ) {
      errors.push(`${prefix}.flags must be a known palette flag bitmask`);
    }

    if (entry.familyKey !== undefined) {
      if (typeof entry.familyKey !== "string" || entry.familyKey.trim().length === 0) {
        errors.push(`${prefix}.familyKey must be a non-empty string`);
      }
    }
    if (entry.stateKeys !== undefined) {
      if (
        !Array.isArray(entry.stateKeys) ||
        entry.stateKeys.length === 0 ||
        !entry.stateKeys.every(
          (key) => typeof key === "string" && key.trim().length > 0,
        )
      ) {
        errors.push(`${prefix}.stateKeys must be a non-empty array of strings`);
      }
    }
  }

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

/**
 * Builds the immutable verified colour source from the generated palette.
 * sRGB bytes are reconstructed deterministically from the verified HSV values
 * (the compiler already checked the round trip) and never invented. Runtime
 * discovery does not mutate this source.
 */
export function createPaletteColorSource(
  entries: readonly GeneratedPaletteEntry[] = PALETTE_ENTRIES,
  metadata: PaletteMetadata = PALETTE_METADATA,
): VerifiedColorSource {
  const records = [];
  for (const entry of entries) {
    const hsv = entry.hsv;
    const rgb = hsvToRgb(hsv[0], hsv[1], hsv[2]);
    const srgb: [number, number, number] = [
      Math.round(Math.max(0, Math.min(1, rgb[0])) * 255),
      Math.round(Math.max(0, Math.min(1, rgb[1])) * 255),
      Math.round(Math.max(0, Math.min(1, rgb[2])) * 255),
    ];
    records.push({
      id: entry.id,
      srgb,
      hsv: { h: hsv[0], s: hsv[1], v: hsv[2] },
      oklab: [entry.lab[0], entry.lab[1], entry.lab[2]] as [number, number, number],
      variance: entry.v,
      flags: entry.flags,
      ...(entry.familyKey !== undefined ? { familyKey: entry.familyKey } : {}),
      ...(entry.stateKeys !== undefined ? { stateKeys: entry.stateKeys } : {}),
      provenance: {
        source: metadata.source,
        license: metadata.license,
        version: metadata.sourceVersion,
        measurementMethod: metadata.measurementMethod,
      },
    });
  }
  return createVerifiedColorSource(records);
}

export interface ScoreColorOptions {
  readonly varianceWeight?: number;
}

export interface ScoredCandidate {
  readonly id: string;
  readonly colorDistance: number;
  readonly varianceDifference: number;
  readonly variancePenalty: number;
  readonly score: number;
}

function validateLab(value: unknown, label: string): Oklab {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new RangeError(`${label} must be a three-number Oklab tuple`);
  }
  for (let index = 0; index < 3; index += 1) {
    if (!isFiniteNumber(value[index])) {
      throw new RangeError(`${label} must contain only finite numbers`);
    }
  }
  return [value[0], value[1], value[2]];
}

function validateTargetVariance(value: unknown, label = "targetVariance"): number {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a finite number in [0, 1]`);
  }
  return value;
}

function resolveVarianceWeight(options: ScoreColorOptions | undefined): number {
  if (options === undefined) {
    return COLOR_WEIGHT_VARIANCE;
  }
  if (!isPlainObject(options)) {
    throw new TypeError("Scoring options must be an object");
  }
  const weight = options.varianceWeight;
  if (weight === undefined) {
    return COLOR_WEIGHT_VARIANCE;
  }
  if (!isFiniteNumber(weight) || weight < 0) {
    throw new RangeError("varianceWeight must be a finite non-negative number");
  }
  return weight;
}

function validateCandidate(candidate: unknown, label: string): ColorCandidate {
  if (!isPlainObject(candidate) || !isPlainObject(candidate.color)) {
    throw new TypeError(`${label} must be a colour candidate`);
  }
  if (typeof candidate.id !== "string" || candidate.id.length === 0) {
    throw new RangeError(`${label}.id must be a non-empty string`);
  }
  validateLab(candidate.color.oklab, `${label}.color.oklab`);
  validateTargetVariance(candidate.color.variance, `${label}.color.variance`);
  return candidate as unknown as ColorCandidate;
}

/**
 * Score(P, C) = D_oklab(P, C) + w_v * abs(P.v - v_target).
 * `w_v` defaults to COLOR_WEIGHT_VARIANCE (0.05) and is always supplied
 * explicitly by callers that care about a different roughness preference.
 */
export function scoreColorCandidate(
  candidate: unknown,
  targetLab: unknown,
  targetVariance: unknown,
  options?: ScoreColorOptions,
): ScoredCandidate {
  const parsedCandidate = validateCandidate(candidate, "candidate");
  const lab = validateLab(targetLab, "targetLab");
  const variance = validateTargetVariance(targetVariance);
  const varianceWeight = resolveVarianceWeight(options);
  const colorDistance = oklabDistance(parsedCandidate.color.oklab, lab);
  const varianceDifference = Math.abs(parsedCandidate.color.variance - variance);
  const variancePenalty = varianceDifference * varianceWeight;
  return Object.freeze({
    id: parsedCandidate.id,
    colorDistance,
    varianceDifference,
    variancePenalty,
    score: colorDistance + variancePenalty,
  });
}

/**
 * Ranks candidates by score ascending with deterministic lexical id
 * tie-breaks. Candidate inputs are not mutated.
 */
export function rankColorCandidates(
  candidates: unknown,
  targetLab: unknown,
  targetVariance: unknown,
  options?: ScoreColorOptions,
): readonly ScoredCandidate[] {
  if (!Array.isArray(candidates)) {
    throw new TypeError("candidates must be an array");
  }
  const lab = validateLab(targetLab, "targetLab");
  const variance = validateTargetVariance(targetVariance);
  // Validate options even when the candidate list is empty so invalid
  // configuration never silently succeeds.
  const varianceWeight = resolveVarianceWeight(options);
  const scored = candidates.map((candidate) =>
    scoreColorCandidate(candidate, lab, variance, { varianceWeight }),
  );
  scored.sort((left, right) => {
    if (left.score < right.score) {
      return -1;
    }
    if (left.score > right.score) {
      return 1;
    }
    return compareIds(left.id, right.id);
  });
  return Object.freeze(scored.map((entry) => Object.freeze(entry)));
}

export function selectNearestCandidate(
  candidates: unknown,
  targetLab: unknown,
  targetVariance: unknown,
  options?: ScoreColorOptions,
): ScoredCandidate | undefined {
  const ranked = rankColorCandidates(candidates, targetLab, targetVariance, options);
  return ranked[0];
}

interface ParsedTarget {
  readonly lab: Oklab;
  readonly variance: number;
}

function parseTarget(value: unknown, index: number): ParsedTarget {
  if (Array.isArray(value)) {
    return {
      lab: validateLab(value, `targets[${index}]`),
      variance: 0,
    };
  }
  if (isPlainObject(value)) {
    const labValue = value.lab ?? value.oklab;
    const varianceValue = value.variance ?? 0;
    return {
      lab: validateLab(labValue, `targets[${index}].lab`),
      variance: validateTargetVariance(varianceValue, `targets[${index}].variance`),
    };
  }
  throw new RangeError(`targets[${index}] must be an Oklab tuple or target object`);
}

/**
 * Greedily picks the best unused candidate for each target. Stops when no
 * candidate remains; never returns duplicate IDs.
 */
export function pickUniqueCandidates(
  candidates: unknown,
  targets: unknown,
  options?: ScoreColorOptions,
): readonly ScoredCandidate[] {
  if (!Array.isArray(candidates)) {
    throw new TypeError("candidates must be an array");
  }
  if (!Array.isArray(targets)) {
    throw new TypeError("targets must be an array");
  }
  const varianceWeight = resolveVarianceWeight(options);
  const parsedCandidates = candidates.map((candidate, index) =>
    validateCandidate(candidate, `candidates[${index}]`),
  );
  const parsedTargets = targets.map((target, index) => parseTarget(target, index));
  const used = new Set<string>();
  const picked: ScoredCandidate[] = [];

  for (const target of parsedTargets) {
    const remaining = parsedCandidates.filter((candidate) => !used.has(candidate.id));
    if (remaining.length === 0) {
      break;
    }
    const best = selectNearestCandidate(remaining, target.lab, target.variance, {
      varianceWeight,
    });
    if (best === undefined) {
      break;
    }
    picked.push(best);
    used.add(best.id);
  }
  return Object.freeze(picked.map((entry) => Object.freeze({ ...entry })));
}

export interface ColorCandidateLibrary {
  getColorCandidates(options?: ColorCandidateOptions): readonly ColorCandidate[];
}

/**
 * Returns eligible colour candidates from the runtime block library. The
 * library's registry gate enforces availability and color_verified status;
 * color_unverified and unavailable blocks never appear here.
 */
export function eligibleCandidatesFromLibrary(
  library: unknown,
  options?: ColorCandidateOptions,
): readonly ColorCandidate[] {
  if (!isPlainObject(library) || typeof library.getColorCandidates !== "function") {
    throw new TypeError("A block library with getColorCandidates is required");
  }
  const raw = (library as unknown as ColorCandidateLibrary).getColorCandidates(options);
  if (!Array.isArray(raw)) {
    throw new TypeError("library.getColorCandidates must return an array");
  }
  return Object.freeze(raw.slice());
}
