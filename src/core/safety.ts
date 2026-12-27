/**
 * Pure conservative safety guards for destructive world operations.
 *
 * Permission uses only the documented stable Script API creative-mode gate
 * (`Player.getGameMode() === GameMode.Creative`). The pinned
 * @minecraft/server@2.0.0 declarations expose no operator-level `isOp` API;
 * this module never assumes one and never infers permission from identifiers
 * or display names.
 *
 * Unknown/unloaded chunk data is never treated as air, capability/colour
 * checks never silently fall back to a default block, and every check returns
 * a frozen structured result instead of mutating caller data.
 */
import {
  checkCapability,
  type CapabilityCheckResult,
} from "../blocks/compatibility.js";
import {
  isPlainRecord,
  normalizeBlockId,
  type RegisteredBlockRecord,
} from "../blocks/types.js";
import {
  calculateBoundsVolume,
  clampBoundsToHeight,
  collectChunkKeys,
  normalizeBlockBounds,
  normalizeHeightRange,
  type BlockBounds,
} from "../geometry/bounds.js";

export const DEFAULT_MAX_EDIT_BLOCKS = 4096;
export const DEFAULT_MAX_SNAPSHOT_AXIS = 64;
export const CREATIVE_GAME_MODE = "creative" as const;

export interface SafetyFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

function failure(code: string, message: string): SafetyFailure {
  return Object.freeze({ ok: false, code, message });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : String(error);
}

// ---------------------------------------------------------------------------
// Permission
// ---------------------------------------------------------------------------

export type PermissionResult =
  | { readonly ok: true; readonly gameMode: typeof CREATIVE_GAME_MODE }
  | SafetyFailure;

/**
 * Documented creative-mode gate. Survival, adventure, spectator, unknown
 * strings, and non-string values are all rejected with an actionable reason.
 */
export function checkCreativePermission(gameMode: unknown): PermissionResult {
  if (gameMode === CREATIVE_GAME_MODE) {
    return Object.freeze({ ok: true, gameMode: CREATIVE_GAME_MODE });
  }
  const observed = typeof gameMode === "string" && gameMode.length > 0 ? gameMode : "unknown";
  return failure(
    "permission_denied",
    `Creative mode is required for destructive edits; current game mode is ${observed}`,
  );
}

// ---------------------------------------------------------------------------
// Block identifier
// ---------------------------------------------------------------------------

export type BlockIdentifierResult =
  | { readonly ok: true; readonly id: string }
  | SafetyFailure;

export function validateBlockIdentifier(value: unknown): BlockIdentifierResult {
  const normalized = normalizeBlockId(value);
  if (normalized === undefined) {
    return failure(
      "invalid_block_id",
      "Block identifier must be a canonical namespace:path identifier",
    );
  }
  return Object.freeze({ ok: true, id: normalized });
}

// ---------------------------------------------------------------------------
// Bounds and edit/snapshot limits
// ---------------------------------------------------------------------------

export interface SafetyLimits {
  readonly maxBlocks?: number;
  readonly maxSnapshotAxis?: number;
}

export interface ResolvedSafetyLimits {
  readonly maxBlocks: number;
  readonly maxSnapshotAxis: number;
}

export interface BoundsSize {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

type LimitsResolution =
  | { readonly ok: true; readonly limits: ResolvedSafetyLimits }
  | SafetyFailure;

function resolveLimit(
  field: "maxBlocks" | "maxSnapshotAxis",
  value: unknown,
  hardMaximum: number,
): number | SafetyFailure {
  if (value === undefined) {
    return hardMaximum;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return failure(
      "invalid_limits",
      `Safety limit ${field} must be a positive integer between 1 and ${hardMaximum}`,
    );
  }
  if (value > hardMaximum) {
    return failure(
      "invalid_limits",
      `Safety limit ${field} cannot exceed the built-in cap ${hardMaximum}; request a smaller cap instead`,
    );
  }
  return value;
}

function resolveSafetyLimits(options: unknown): LimitsResolution {
  if (options === undefined) {
    return {
      ok: true,
      limits: Object.freeze({
        maxBlocks: DEFAULT_MAX_EDIT_BLOCKS,
        maxSnapshotAxis: DEFAULT_MAX_SNAPSHOT_AXIS,
      }),
    };
  }
  if (!isPlainRecord(options)) {
    return failure("invalid_limits", "Safety limits must be an object with optional numeric caps");
  }
  const maxBlocks = resolveLimit(
    "maxBlocks",
    Reflect.get(options, "maxBlocks"),
    DEFAULT_MAX_EDIT_BLOCKS,
  );
  if (typeof maxBlocks !== "number") {
    return maxBlocks;
  }
  const maxSnapshotAxis = resolveLimit(
    "maxSnapshotAxis",
    Reflect.get(options, "maxSnapshotAxis"),
    DEFAULT_MAX_SNAPSHOT_AXIS,
  );
  if (typeof maxSnapshotAxis !== "number") {
    return maxSnapshotAxis;
  }
  return {
    ok: true,
    limits: Object.freeze({ maxBlocks, maxSnapshotAxis }),
  };
}

export type BoundsSafetyResult =
  | {
      readonly ok: true;
      readonly bounds: BlockBounds;
      readonly volume: number;
      readonly size: BoundsSize;
      readonly limits: ResolvedSafetyLimits;
    }
  | SafetyFailure;

/**
 * Validates bounds, normalizes reversed corners, computes an overflow-safe
 * volume, and enforces the edit block-count cap and per-axis snapshot cap.
 * Negative coordinates are valid; non-integers, reversed-size overflow, and
 * volumes beyond the caps are rejected.
 */
export function checkBoundsSafety(
  bounds: unknown,
  options?: unknown,
): BoundsSafetyResult {
  const limitsResolution = resolveSafetyLimits(options);
  if (!limitsResolution.ok) {
    return limitsResolution;
  }
  let normalized: BlockBounds;
  try {
    normalized = normalizeBlockBounds(bounds);
  } catch (error) {
    return failure("invalid_bounds", errorMessage(error));
  }
  let volume: number;
  try {
    volume = calculateBoundsVolume(normalized);
  } catch (error) {
    return failure("bounds_overflow", errorMessage(error));
  }
  const size: BoundsSize = Object.freeze({
    x: normalized.max.x - normalized.min.x + 1,
    y: normalized.max.y - normalized.min.y + 1,
    z: normalized.max.z - normalized.min.z + 1,
  });
  const { maxBlocks, maxSnapshotAxis } = limitsResolution.limits;
  if (size.x > maxSnapshotAxis || size.y > maxSnapshotAxis || size.z > maxSnapshotAxis) {
    return failure(
      "snapshot_axis_limit_exceeded",
      `Selection size ${size.x}x${size.y}x${size.z} exceeds the snapshot axis limit of ${maxSnapshotAxis}`,
    );
  }
  if (volume > maxBlocks) {
    return failure(
      "edit_limit_exceeded",
      `Selection volume ${volume} exceeds the edit limit of ${maxBlocks} blocks`,
    );
  }
  return Object.freeze({
    ok: true,
    bounds: normalized,
    volume,
    size,
    limits: limitsResolution.limits,
  });
}

// ---------------------------------------------------------------------------
// Chunk availability
// ---------------------------------------------------------------------------

export type ChunkStatusResult =
  | { readonly ok: true; readonly status: "loaded" }
  | SafetyFailure;

/**
 * Validates an aggregate chunk-load status. Only "loaded" is editable;
 * "unloaded" and "unknown" (or invalid data) are rejected. Never treats
 * unknown/unloaded data as air.
 */
export function checkChunkStatus(status: unknown): ChunkStatusResult {
  if (status === "loaded") {
    return Object.freeze({ ok: true, status: "loaded" as const });
  }
  if (status === "unloaded") {
    return failure(
      "chunks_unloaded",
      "Chunks covering the selection are unloaded; wait for them to load before editing",
    );
  }
  return failure(
    "chunks_unknown",
    "Chunk load status is unknown; unknown or unloaded chunks are never treated as air",
  );
}

export type ChunkCoverageResult =
  | { readonly ok: true; readonly chunks: readonly string[] }
  | SafetyFailure;

/**
 * Verifies every chunk key touched by bounds has an explicit "loaded" status.
 * Missing keys are treated as unknown (never loaded/air). Accepts either a
 * plain status record or a Map keyed by "chunkX,chunkZ".
 */
export function checkChunkCoverage(
  bounds: unknown,
  chunkData: unknown,
): ChunkCoverageResult {
  let normalized: BlockBounds;
  try {
    normalized = normalizeBlockBounds(bounds);
  } catch (error) {
    return failure("invalid_bounds", errorMessage(error));
  }
  let keys: readonly string[];
  try {
    keys = collectChunkKeys(normalized);
  } catch (error) {
    return failure("bounds_overflow", errorMessage(error));
  }
  const isMap = chunkData instanceof Map;
  if (!isMap && !isPlainRecord(chunkData)) {
    return failure(
      "invalid_chunk_data",
      "Chunk data must be a status record or Map keyed by chunk coordinates",
    );
  }
  const unloadedKeys: string[] = [];
  const unknownKeys: string[] = [];
  for (const key of keys) {
    let status: unknown;
    if (chunkData instanceof Map) {
      status = chunkData.get(key);
    } else if (isPlainRecord(chunkData)) {
      const ownStatus = Object.prototype.hasOwnProperty.call(chunkData, key)
        ? chunkData[key]
        : undefined;
      status = ownStatus;
    } else {
      status = undefined;
    }
    if (status === undefined) {
      unknownKeys.push(key);
      continue;
    }
    if (status === "loaded") {
      continue;
    }
    if (status === "unloaded") {
      unloadedKeys.push(key);
      continue;
    }
    if (status === "unknown") {
      unknownKeys.push(key);
      continue;
    }
    return failure(
      "invalid_chunk_data",
      `Chunk ${key} has an invalid load status; expected loaded, unloaded, or unknown`,
    );
  }
  if (unloadedKeys.length > 0) {
    return failure(
      "chunks_unloaded",
      `Chunk ${unloadedKeys[0] ?? ""} is unloaded; wait for all ${unloadedKeys.length} affected chunk(s) to load before editing`,
    );
  }
  if (unknownKeys.length > 0) {
    return failure(
      "chunks_unknown",
      `Chunk ${unknownKeys[0] ?? ""} has unknown load status; unknown or unloaded chunks are never treated as air`,
    );
  }
  return Object.freeze({ ok: true, chunks: Object.freeze([...keys]) });
}

// ---------------------------------------------------------------------------
// Cancellation
// ---------------------------------------------------------------------------

export type CancellationResult =
  | { readonly ok: true; readonly cancelled: false }
  | SafetyFailure;

export function checkCancellation(cancelled: unknown): CancellationResult {
  if (cancelled === undefined || cancelled === false) {
    return Object.freeze({ ok: true, cancelled: false as const });
  }
  if (cancelled === true) {
    return failure("cancelled", "Operation was cancelled before completion");
  }
  return failure(
    "invalid_cancellation_flag",
    "Cancellation flag must be a boolean when supplied",
  );
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

export type SelectionSafetyFailure = SafetyFailure & {
  readonly missing?: readonly string[];
};

export type SelectionSafetyResult =
  | { readonly ok: true; readonly bounds: BlockBounds; readonly volume: number }
  | SelectionSafetyFailure;

/**
 * Validates a selection result produced by SelectionState.getSelection().
 * Missing and incomplete selections are rejected with their specific code.
 */
export function checkSelection(selection: unknown): SelectionSafetyResult {
  if (selection === undefined || selection === null) {
    return failure("missing_selection", "No selection corners are set; set Pos1 and Pos2 first");
  }
  if (!isPlainRecord(selection)) {
    return failure("invalid_selection", "Selection result must be an object");
  }
  const status: unknown = Reflect.get(selection, "ok");
  if (status === false) {
    const rawCode: unknown = Reflect.get(selection, "code");
    const rawMessage: unknown = Reflect.get(selection, "message");
    const rawMissing: unknown = Reflect.get(selection, "missing");
    const code =
      typeof rawCode === "string" && rawCode.length > 0
        ? rawCode
        : "invalid_selection";
    if (code !== "missing_selection" && code !== "incomplete_selection") {
      if (code === "invalid_selection") {
        return failure(code, "Selection result is invalid");
      }
      return failure(code, typeof rawMessage === "string" && rawMessage.length > 0 ? rawMessage : "Selection is unavailable");
    }
    const defaultMessage =
      code === "missing_selection"
        ? "No selection corners are set; set Pos1 and Pos2 first"
        : "Selection is incomplete; set the missing corner";
    let missing: readonly string[] | undefined;
    if (Array.isArray(rawMissing) && rawMissing.every((entry) => typeof entry === "string")) {
      missing = Object.freeze([...rawMissing]);
    }
    return Object.freeze({
      ok: false,
      code,
      message:
        typeof rawMessage === "string" && rawMessage.length > 0
          ? rawMessage
          : defaultMessage,
      ...(missing !== undefined ? { missing } : {}),
    });
  }
  if (status !== true) {
    return failure("invalid_selection", "Selection result must declare ok as true or false");
  }
  let bounds: BlockBounds;
  try {
    bounds = normalizeBlockBounds(Reflect.get(selection, "bounds"));
  } catch (error) {
    return failure("invalid_selection", `Selection bounds are invalid: ${errorMessage(error)}`);
  }
  let volume: number;
  try {
    volume = calculateBoundsVolume(bounds);
  } catch (error) {
    return failure("bounds_overflow", errorMessage(error));
  }
  return Object.freeze({ ok: true, bounds, volume });
}

// ---------------------------------------------------------------------------
// Dimension height clamping
// ---------------------------------------------------------------------------

export type HeightSafetyResult =
  | {
      readonly ok: true;
      readonly bounds: BlockBounds;
      readonly originalBounds: BlockBounds;
      readonly clamped: boolean;
      readonly warning?: string;
    }
  | SafetyFailure;

/**
 * Clamps a bounds box's Y extent to the dimension height range. Partially
 * out-of-height boxes succeed with clamped=true and an explicit warning;
 * boxes entirely outside the height range are rejected.
 */
export function checkHeightSafety(
  bounds: unknown,
  heightRange: unknown,
): HeightSafetyResult {
  let normalized: BlockBounds;
  try {
    normalized = normalizeBlockBounds(bounds);
  } catch (error) {
    return failure("invalid_bounds", errorMessage(error));
  }
  let height: { readonly min: number; readonly max: number };
  try {
    height = normalizeHeightRange(heightRange);
  } catch (error) {
    return failure("invalid_height_range", errorMessage(error));
  }
  const clampedBounds = clampBoundsToHeight(normalized, height);
  if (clampedBounds === undefined) {
    return failure(
      "outside_height",
      `Selection Y range ${normalized.min.y}..${normalized.max.y} is completely outside the dimension height range ${height.min}..${height.max}`,
    );
  }
  const clamped =
    clampedBounds.min.y !== normalized.min.y || clampedBounds.max.y !== normalized.max.y;
  if (!clamped) {
    return Object.freeze({
      ok: true,
      bounds: clampedBounds,
      originalBounds: normalized,
      clamped: false,
    });
  }
  return Object.freeze({
    ok: true,
    bounds: clampedBounds,
    originalBounds: normalized,
    clamped: true,
    warning: `Selection extends outside the dimension height range ${height.min}..${height.max}; Y was clamped from ${normalized.min.y}..${normalized.max.y} to ${clampedBounds.min.y}..${clampedBounds.max.y}.`,
  });
}

// ---------------------------------------------------------------------------
// Registry capability and colour-verification gating
// ---------------------------------------------------------------------------

export interface FeatureRequirement {
  readonly capability?: string;
  readonly capabilities?: readonly string[];
  readonly colorCritical?: boolean;
}

export type FeatureCheckResult =
  | {
      readonly ok: true;
      readonly id: string;
      readonly record: RegisteredBlockRecord;
      readonly capabilities: readonly string[];
    }
  | SafetyFailure;

function isRegisteredBlockRecord(value: unknown): value is RegisteredBlockRecord {
  if (!isPlainRecord(value)) {
    return false;
  }
  const capabilities = value.capabilities;
  return (
    typeof value.id === "string" &&
    typeof value.available === "boolean" &&
    typeof value.metadataVerified === "boolean" &&
    (value.colorStatus === "color_verified" || value.colorStatus === "color_unverified") &&
    isPlainRecord(capabilities)
  );
}

function readRequirements(requirements: unknown): {
  readonly ok: true;
  readonly colorCritical: boolean;
  readonly capabilities: readonly string[];
} | SafetyFailure {
  if (requirements === undefined) {
    return { ok: true, colorCritical: false, capabilities: Object.freeze([]) };
  }
  if (!isPlainRecord(requirements)) {
    return failure("invalid_requirements", "Feature requirements must be an object");
  }
  const capability: unknown = Reflect.get(requirements, "capability");
  const capabilities: unknown = Reflect.get(requirements, "capabilities");
  const colorCritical: unknown = Reflect.get(requirements, "colorCritical");
  if (
    capability !== undefined &&
    (typeof capability !== "string" || capability.trim().length === 0)
  ) {
    return failure(
      "invalid_requirements",
      "Required capability must be a non-empty capability name",
    );
  }
  if (
    capabilities !== undefined &&
    (!Array.isArray(capabilities) ||
      !capabilities.every((entry) => typeof entry === "string" && entry.trim().length > 0))
  ) {
    return failure(
      "invalid_requirements",
      "Required capabilities must be an array of non-empty capability names",
    );
  }
  if (colorCritical !== undefined && typeof colorCritical !== "boolean") {
    return failure("invalid_requirements", "colorCritical must be a boolean when supplied");
  }
  const collected: string[] = [];
  if (typeof capability === "string") {
    collected.push(capability);
  }
  if (Array.isArray(capabilities)) {
    for (const entry of capabilities) {
      if (typeof entry === "string" && !collected.includes(entry)) {
        collected.push(entry);
      }
    }
  }
  return {
    ok: true,
    colorCritical: colorCritical === true,
    capabilities: Object.freeze(collected),
  };
}

/**
 * Optional registry/capability integration for destructive edits and feature
 * use. Rejects unregistered, unavailable, unsupported, unknown-capability,
 * metadata-unverified capability requests, and color-critical use of
 * color_unverified records. Colour checks run before capability checks so an
 * unverified colour record is reported explicitly.
 */
export function checkBlockForFeature(
  record: unknown,
  requirements?: unknown,
): FeatureCheckResult {
  const parsed = readRequirements(requirements);
  if (!parsed.ok) {
    return parsed;
  }
  if (record === undefined || record === null) {
    return failure("not_registered", "Block is not registered in the runtime block registry");
  }
  if (!isRegisteredBlockRecord(record)) {
    return failure("invalid_record", "Block registry record is malformed");
  }
  if (record.available !== true) {
    return failure(
      "unavailable_block",
      `Block ${record.id} is unavailable; the operation cannot proceed`,
    );
  }
  if (parsed.colorCritical && record.colorStatus !== "color_verified") {
    return failure(
      "color_unverified",
      `Block ${record.id} has unverified colour data and is excluded from colour-critical features`,
    );
  }
  for (const capability of parsed.capabilities) {
    const check: CapabilityCheckResult = checkCapability(record, capability);
    if (!check.ok) {
      return failure(check.code, check.message);
    }
  }
  return Object.freeze({
    ok: true,
    id: record.id,
    record,
    capabilities: parsed.capabilities,
  });
}

// ---------------------------------------------------------------------------
// Composite destructive-edit preflight
// ---------------------------------------------------------------------------

export interface DestructiveEditRequest {
  readonly gameMode: unknown;
  readonly blockId: unknown;
  readonly bounds: unknown;
  readonly heightRange: unknown;
  readonly chunkStatus?: unknown;
  readonly chunkData?: unknown;
  readonly selection?: unknown;
  readonly cancelled?: unknown;
  readonly blockRecord?: unknown;
  readonly feature?: unknown;
  readonly limits?: unknown;
}

export type DestructiveEditResult =
  | {
      readonly ok: true;
      readonly gameMode: typeof CREATIVE_GAME_MODE;
      readonly blockId: string;
      readonly bounds: BlockBounds;
      readonly originalBounds: BlockBounds;
      readonly volume: number;
      readonly heightClamped: boolean;
      readonly warning?: string;
      readonly limits: ResolvedSafetyLimits;
      readonly chunks?: readonly string[];
    }
  | SelectionSafetyFailure;

/**
 * Runs the destructive-edit preflight guards in a fixed deterministic order:
 * request shape, creative permission, canonical block ID, optional selection,
 * cancellation, height clamp, bounds/limits, chunk data, then optional block
 * capability/colour requirements. Callers must supply explicit chunk status
 * or per-chunk data; omitted data is rejected rather than treated as air.
 */
export function checkDestructiveEdit(request: unknown): DestructiveEditResult {
  if (!isPlainRecord(request)) {
    return failure("invalid_request", "Destructive edit request must be an object");
  }

  const permission = checkCreativePermission(Reflect.get(request, "gameMode"));
  if (!permission.ok) {
    return permission;
  }

  const identifier = validateBlockIdentifier(Reflect.get(request, "blockId"));
  if (!identifier.ok) {
    return identifier;
  }

  const selectionValue: unknown = Reflect.get(request, "selection");
  if (selectionValue !== undefined) {
    const selection = checkSelection(selectionValue);
    if (!selection.ok) {
      return selection;
    }
  }

  const cancellation = checkCancellation(Reflect.get(request, "cancelled"));
  if (!cancellation.ok) {
    return cancellation;
  }

  const height = checkHeightSafety(
    Reflect.get(request, "bounds"),
    Reflect.get(request, "heightRange"),
  );
  if (!height.ok) {
    return height;
  }

  const boundsSafety = checkBoundsSafety(height.bounds, Reflect.get(request, "limits"));
  if (!boundsSafety.ok) {
    return boundsSafety;
  }

  const chunkStatus: unknown = Reflect.get(request, "chunkStatus");
  const chunkData: unknown = Reflect.get(request, "chunkData");
  let chunks: readonly string[] | undefined;
  if (chunkStatus !== undefined) {
    const statusCheck = checkChunkStatus(chunkStatus);
    if (!statusCheck.ok) {
      return statusCheck;
    }
  } else if (chunkData !== undefined) {
    const coverage = checkChunkCoverage(boundsSafety.bounds, chunkData);
    if (!coverage.ok) {
      return coverage;
    }
    chunks = coverage.chunks;
  } else {
    return failure(
      "missing_chunk_status",
      "Chunk load status or per-chunk data is required; chunks are never assumed loaded or air",
    );
  }

  const feature: unknown = Reflect.get(request, "feature");
  const blockRecord: unknown = Reflect.get(request, "blockRecord");
  if (feature !== undefined) {
    const featureCheck = checkBlockForFeature(blockRecord, feature);
    if (!featureCheck.ok) {
      return featureCheck;
    }
  } else if (blockRecord !== undefined && blockRecord !== null) {
    const recordCheck = checkBlockForFeature(blockRecord);
    if (!recordCheck.ok) {
      return recordCheck;
    }
  }

  return Object.freeze({
    ok: true,
    gameMode: CREATIVE_GAME_MODE,
    blockId: identifier.id,
    bounds: boundsSafety.bounds,
    originalBounds: height.originalBounds,
    volume: boundsSafety.volume,
    heightClamped: height.clamped,
    ...(height.warning !== undefined ? { warning: height.warning } : {}),
    limits: boundsSafety.limits,
    ...(chunks !== undefined ? { chunks } : {}),
  });
}
