/**
 * Pure Phase 3 colour workflows: turn verified colour candidates plus a
 * bounded selection into a per-position fill plan, or into an explainable
 * report. No Minecraft imports; neighbour data is supplied by the adapter
 * through plain callbacks.
 */
import type { BlockLibrary } from "../blocks/library.js";
import type { ColorCandidate } from "../blocks/types.js";
import {
  mapInspectionToNeighborSample,
  shadeOklabLightness,
  type AoNeighborSample,
  type AoSettings,
  type NeighborSampleState,
} from "../color/ambientOcclusion.js";
import {
  selectDitheredGradientBlock,
  type DitherGradientMode,
} from "../color/dithering.js";
import {
  generateGradientSuggestedPalette,
  type GradientFailure,
} from "../color/gradient.js";
import { selectNearestCandidate, type ScoredCandidate } from "../color/palette.js";
import {
  remapVerifiedHsvCandidates,
} from "../color/remap.js";
import { filterShapeLockCandidates } from "../color/shapeLock.js";
import { findSimilarBlocks } from "../color/similarity.js";
import type { HsvAdjustment } from "../color/hsv.js";
import type { Oklab } from "../color/types.js";
import type { BlockBounds, BlockPosition } from "../geometry/bounds.js";

export interface FillPlanSuccess {
  readonly ok: true;
  readonly blockId: string;
  readonly blockMap: Readonly<Record<string, string>>;
  readonly palette: readonly string[];
  readonly message: string;
  readonly warning?: string;
}

export interface WorkflowFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type FillPlanResult = FillPlanSuccess | WorkflowFailure;

export interface GradientFillRequest {
  readonly stops: readonly string[];
  readonly steps: number;
  readonly varianceWeight?: number;
  readonly maxPositions?: number;
}

export interface DitheredFillRequest {
  readonly stops: readonly string[];
  readonly mode: DitherGradientMode;
  readonly strength: number;
  readonly seed?: number;
  readonly frequency?: number;
  readonly bayerSize?: number;
  readonly varianceWeight?: number;
  readonly maxPositions?: number;
}

export interface HsvFillRequest {
  readonly targetId: string;
  readonly adjustment: HsvAdjustment;
  readonly varianceWeight?: number;
  readonly maxPositions?: number;
}

export interface AoFillRequest {
  readonly targetId: string;
  readonly settings?: AoSettings;
  readonly varianceWeight?: number;
  readonly maxPositions?: number;
  readonly sampleNeighbors: (position: BlockPosition) => readonly unknown[];
}

export interface SimilarReportRequest {
  readonly targetId: string;
  readonly varianceWeight?: number;
  readonly limit?: number;
}

export interface SimilarReportSuccess {
  readonly ok: true;
  readonly targetId: string;
  readonly suggestions: readonly ScoredCandidate[];
  readonly message: string;
}

export type SimilarReportResult = SimilarReportSuccess | WorkflowFailure;

export interface ShapeLockReportSuccess {
  readonly ok: true;
  readonly fromId: string;
  readonly familyKey: string;
  readonly stateKeys: readonly string[];
  readonly candidateIds: readonly string[];
  readonly message: string;
}

export type ShapeLockReportResult = ShapeLockReportSuccess | WorkflowFailure;

function failure(code: string, message: string): WorkflowFailure {
  return Object.freeze({ ok: false as const, code, message });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positionKey(position: BlockPosition): string {
  return `${position.x},${position.y},${position.z}`;
}

function enumeratePositions(
  bounds: BlockBounds,
  maxPositions: number | undefined,
): readonly BlockPosition[] | WorkflowFailure {
  if (!isPlainObject(bounds) || !isPlainObject(bounds.min) || !isPlainObject(bounds.max)) {
    return failure("invalid_bounds", "Selection bounds must be normalized");
  }
  const { min, max } = bounds;
  for (const value of [min.x, min.y, min.z, max.x, max.y, max.z]) {
    if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
      return failure("invalid_bounds", "Selection bounds must be finite integers");
    }
  }
  if (min.x > max.x || min.y > max.y || min.z > max.z) {
    return failure("invalid_bounds", "Selection bounds must be normalized");
  }
  const limit = maxPositions ?? 4096;
  if (!Number.isInteger(limit) || limit <= 0) {
    return failure("invalid_limit", "maxPositions must be a positive integer");
  }
  const volume =
    (max.x - min.x + 1) * (max.y - min.y + 1) * (max.z - min.z + 1);
  if (!Number.isSafeInteger(volume) || volume > limit) {
    return failure(
      "selection_too_large",
      `Selection volume ${volume} exceeds the colour workflow limit of ${limit} blocks`,
    );
  }
  const positions: BlockPosition[] = [];
  for (let x = min.x; x <= max.x; x += 1) {
    for (let y = min.y; y <= max.y; y += 1) {
      for (let z = min.z; z <= max.z; z += 1) {
        positions.push({ x, y, z });
      }
    }
  }
  return Object.freeze(positions);
}

function isFailure(value: unknown): value is WorkflowFailure {
  return isPlainObject(value) && value.ok === false;
}

function findCandidate(
  candidates: readonly ColorCandidate[],
  id: string,
): ColorCandidate | undefined {
  return candidates.find((candidate) => candidate.id === id);
}

function progress(position: BlockPosition, bounds: BlockBounds): number {
  const sizes: readonly [number, number, number] = [
    bounds.max.x - bounds.min.x,
    bounds.max.y - bounds.min.y,
    bounds.max.z - bounds.min.z,
  ];
  let axis = 0;
  if (sizes[1]! > sizes[axis]!) {
    axis = 1;
  }
  if (sizes[2]! > sizes[axis]!) {
    axis = 2;
  }
  const extent = sizes[axis]!;
  if (extent <= 0) {
    return 0;
  }
  const coordinate =
    axis === 0 ? position.x - bounds.min.x : axis === 1 ? position.y - bounds.min.y : position.z - bounds.min.z;
  return coordinate / extent;
}

function freezePlan(
  blockMap: Record<string, string>,
  blockId: string,
  palette: readonly string[],
  message: string,
  warning?: string,
): FillPlanSuccess {
  return Object.freeze({
    ok: true as const,
    blockId,
    blockMap: Object.freeze(blockMap),
    palette: Object.freeze([...palette]),
    message,
    ...(warning !== undefined ? { warning } : {}),
  });
}

/**
 * Distributes an Oklab gradient across the selection's longest axis and
 * returns a per-position block map.
 */
export function buildGradientFillPlan(
  candidates: readonly ColorCandidate[],
  bounds: BlockBounds,
  request: GradientFillRequest,
): FillPlanResult {
  const positions = enumeratePositions(bounds, request.maxPositions);
  if (isFailure(positions)) {
    return positions;
  }
  const gradient = generateGradientSuggestedPalette(candidates, {
    stops: request.stops,
    steps: request.steps,
    ...(request.varianceWeight !== undefined
      ? { varianceWeight: request.varianceWeight }
      : {}),
  });
  if (!gradient.ok) {
    const error: GradientFailure = gradient;
    return failure(error.code, error.message);
  }
  const palette = gradient.steps.map((step) => step.id);
  if (palette.length === 0) {
    return failure("empty_gradient", "Gradient produced no palette entries");
  }
  const blockMap: Record<string, string> = {};
  for (const position of positions) {
    const index =
      palette.length === 1
        ? 0
        : Math.round(progress(position, bounds) * (palette.length - 1));
    blockMap[positionKey(position)] = palette[index] ?? palette[0]!;
  }
  return freezePlan(
    blockMap,
    palette[0]!,
    palette,
    `Gradient palette: ${palette.join(", ")}`,
    gradient.warning,
  );
}

/** Per-position dithered gradient plan (linear, radial or 3D). */
export function buildDitheredFillPlan(
  candidates: readonly ColorCandidate[],
  bounds: BlockBounds,
  request: DitheredFillRequest,
): FillPlanResult {
  const positions = enumeratePositions(bounds, request.maxPositions);
  if (isFailure(positions)) {
    return positions;
  }
  const blockMap: Record<string, string> = {};
  const palette: string[] = [];
  let firstId: string | undefined;
  for (const position of positions) {
    const result = selectDitheredGradientBlock(candidates, {
      stops: request.stops,
      bounds,
      position,
      mode: request.mode,
      strength: request.strength,
      seed: request.seed ?? 0,
      frequency: request.frequency ?? 0.25,
      bayerSize: request.bayerSize ?? 4,
      varianceWeight: request.varianceWeight ?? 0.05,
    });
    if (!result.ok) {
      return failure(result.code, result.message);
    }
    if (firstId === undefined) {
      firstId = result.id;
    }
    if (!palette.includes(result.id)) {
      palette.push(result.id);
    }
    blockMap[positionKey(position)] = result.id;
  }
  if (firstId === undefined) {
    return failure("empty_selection", "Dithered gradient selection was empty");
  }
  return freezePlan(
    blockMap,
    firstId,
    palette,
    `Dithered ${request.mode} gradient palette: ${palette.join(", ")}`,
  );
}

/** HSV remap applied uniformly across the selection. */
export function buildHsvFillPlan(
  candidates: readonly ColorCandidate[],
  bounds: BlockBounds,
  request: HsvFillRequest,
): FillPlanResult {
  const positions = enumeratePositions(bounds, request.maxPositions);
  if (isFailure(positions)) {
    return positions;
  }
  const remap = remapVerifiedHsvCandidates(candidates, request.targetId, request.adjustment, {
    ...(request.varianceWeight !== undefined
      ? { varianceWeight: request.varianceWeight }
      : {}),
  });
  if (!remap.ok) {
    return failure(remap.code, remap.message);
  }
  const blockMap: Record<string, string> = {};
  for (const position of positions) {
    blockMap[positionKey(position)] = remap.selected.id;
  }
  return freezePlan(
    blockMap,
    remap.selected.id,
    [remap.selected.id],
    `HSV remap selected ${remap.selected.id} (score ${remap.selected.score.toFixed(4)})`,
  );
}

/**
 * AO shading per position using adapter-supplied neighbour inspections. Any
 * malformed neighbour entry fails safely instead of being treated as air.
 */
export function buildAoFillPlan(
  candidates: readonly ColorCandidate[],
  bounds: BlockBounds,
  request: AoFillRequest,
): FillPlanResult {
  const positions = enumeratePositions(bounds, request.maxPositions);
  if (isFailure(positions)) {
    return positions;
  }
  const target = findCandidate(candidates, request.targetId);
  if (target === undefined) {
    return failure(
      "target_not_eligible",
      `Target ${request.targetId} is not an eligible verified colour candidate`,
    );
  }
  const settings = request.settings ?? {
    occlusionWeight: 0.18,
    ridgeWeight: 0.08,
    ridgeThreshold: 0.2,
  };
  const blockMap: Record<string, string> = {};
  const palette: string[] = [];
  let firstId: string | undefined;
  for (const position of positions) {
    let rawNeighbors: readonly unknown[];
    try {
      rawNeighbors = request.sampleNeighbors(position);
    } catch {
      return failure("neighbor_sampling_failed", "Neighbour sampling failed");
    }
    if (!Array.isArray(rawNeighbors)) {
      return failure("neighbor_sampling_failed", "Neighbour sampling must return an array");
    }
    const samples: AoNeighborSample[] = [];
    for (const raw of rawNeighbors) {
      const state = normalizeNeighborState(raw);
      if (state === undefined) {
        return failure("invalid_neighbor_sample", "Neighbour sample state is invalid");
      }
      samples.push({ state });
    }
    const shaded = shadeOklabLightness(target.color.oklab, samples, settings);
    if (!shaded.ok) {
      return failure(shaded.code, shaded.message);
    }
    const selected = selectNearestCandidate(
      candidates,
      shaded.oklab,
      target.color.variance,
      request.varianceWeight !== undefined
        ? { varianceWeight: request.varianceWeight }
        : undefined,
    );
    if (selected === undefined) {
      return failure("no_eligible_candidate", "No eligible AO candidate exists");
    }
    if (firstId === undefined) {
      firstId = selected.id;
    }
    if (!palette.includes(selected.id)) {
      palette.push(selected.id);
    }
    blockMap[positionKey(position)] = selected.id;
  }
  if (firstId === undefined) {
    return failure("empty_selection", "AO selection was empty");
  }
  return freezePlan(blockMap, firstId, palette, `AO palette: ${palette.join(", ")}`);
}

function normalizeNeighborState(value: unknown): NeighborSampleState | undefined {
  if (value === "solid" || value === "air" || value === "unknown") {
    return value;
  }
  if (isPlainObject(value)) {
    const inspectionState = value.inspection;
    if (inspectionState !== undefined) {
      return mapInspectionToNeighborSample(inspectionState);
    }
    if (value.status !== undefined) {
      return mapInspectionToNeighborSample(value);
    }
    const state = value.state;
    if (state === "solid" || state === "air" || state === "unknown") {
      return state;
    }
  }
  return undefined;
}

/** Explainable similar-block report; never fabricates a suggestion. */
export function buildSimilarReport(
  candidates: readonly ColorCandidate[],
  request: SimilarReportRequest,
): SimilarReportResult {
  const result = findSimilarBlocks(candidates, request.targetId, {
    ...(request.varianceWeight !== undefined
      ? { varianceWeight: request.varianceWeight }
      : {}),
    ...(request.limit !== undefined ? { limit: request.limit } : {}),
  });
  if (!result.ok) {
    return failure(result.code, result.message);
  }
  const lines = result.suggestions.map(
    (entry) =>
      `${entry.id}: Oklab Δ ${entry.colorDistance.toFixed(4)}, variance Δ ${entry.varianceDifference.toFixed(4)}, score ${entry.score.toFixed(4)}`,
  );
  return Object.freeze({
    ok: true as const,
    targetId: result.targetId,
    suggestions: result.suggestions,
    message:
      lines.length > 0
        ? `Similar to ${result.targetId}:\n${lines.join("\n")}`
        : `No similar verified candidates for ${result.targetId}`,
  });
}

/** Shape Lock compatibility report; unsupported or unverified metadata is refused. */
export function buildShapeLockReport(
  library: BlockLibrary,
  fromId: string,
  candidates?: readonly ColorCandidate[],
): ShapeLockReportResult {
  const result = filterShapeLockCandidates(library, fromId, candidates);
  if (!result.ok) {
    return failure(result.code, result.message);
  }
  return Object.freeze({
    ok: true as const,
    fromId: result.fromId,
    familyKey: result.familyKey,
    stateKeys: result.stateKeys,
    candidateIds: Object.freeze(result.candidates.map((candidate) => candidate.id)),
    message: `Shape Lock ${result.familyKey} (${result.stateKeys.join(", ")}): ${result.candidates
      .map((candidate) => candidate.id)
      .join(", ")}`,
  });
}

export type { Oklab };
