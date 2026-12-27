/**
 * Pure Pos1/Pos2 selection state, distance-lock validation, and corner-target
 * resolution from normalized raycast hits. No Minecraft imports.
 */
import {
  blockPositionsEqual,
  calculateBoundsVolume,
  normalizeBlockBounds,
  normalizeBlockPosition,
  type BlockBounds,
  type BlockPosition,
} from "../geometry/bounds.js";

export type SelectionCorner = "pos1" | "pos2";

export const DEFAULT_DISTANCE_LOCK = 8;
export const MIN_DISTANCE_LOCK = 1;
export const MAX_DISTANCE_LOCK = 16;

export interface SelectionSnapshot {
  readonly dimensionId?: string;
  readonly pos1?: BlockPosition;
  readonly pos2?: BlockPosition;
}

export interface SelectionNotice {
  readonly code: "dimension_changed";
  readonly message: string;
  readonly previousDimensionId: string;
  readonly dimensionId: string;
  readonly clearedCorners: readonly SelectionCorner[];
}

export interface SelectionSummary {
  readonly ok: true;
  readonly pos1: BlockPosition;
  readonly pos2: BlockPosition;
  readonly bounds: BlockBounds;
  readonly min: BlockPosition;
  readonly max: BlockPosition;
  readonly size: Readonly<{ x: number; y: number; z: number }>;
  readonly volume: number;
  readonly dimensionId?: string;
}

export type SelectionResult =
  | SelectionSummary
  | {
      readonly ok: false;
      readonly code: "missing_selection" | "incomplete_selection";
      readonly message: string;
      readonly missing: readonly SelectionCorner[];
    };

export type SetCornerResult =
  | {
      readonly ok: true;
      readonly corner: SelectionCorner;
      readonly position: BlockPosition;
      readonly replaced: boolean;
      readonly previousPosition?: BlockPosition;
      readonly state: SelectionSnapshot;
      readonly notice?: SelectionNotice;
    }
  | {
      readonly ok: false;
      readonly code: "invalid_corner" | "invalid_position" | "invalid_dimension";
      readonly message: string;
    };

export type CornerReplacementResult =
  | {
      readonly ok: true;
      readonly corner: SelectionCorner;
      readonly next: BlockPosition;
      readonly current?: BlockPosition;
      readonly samePosition: boolean;
      readonly replacesExisting: boolean;
      readonly requiresConfirmation: boolean;
    }
  | {
      readonly ok: false;
      readonly code: "invalid_corner" | "invalid_position" | "invalid_state";
      readonly message: string;
    };

export type DistanceLockResult =
  | {
      readonly ok: true;
      readonly distance: number;
      readonly maxDistance: number;
    }
  | {
      readonly ok: false;
      readonly code: "invalid_distance" | "invalid_distance_lock" | "beyond_distance_lock";
      readonly message: string;
      readonly distance?: number;
      readonly maxDistance?: number;
    };

export interface CornerTarget {
  readonly blockId: string;
  readonly location: BlockPosition;
  readonly face?: string;
}

export interface CornerTargetOptions {
  readonly maxDistance?: number;
  readonly distance?: number;
}

export type CornerTargetResult =
  | {
      readonly ok: true;
      readonly target: CornerTarget;
      readonly maxDistance: number;
      readonly distance?: number;
    }
  | { readonly ok: false; readonly code: string; readonly message: string };

function isObjectRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : String(error);
}

/**
 * Strictly validates a distance-lock value. Undefined uses the default 8;
 * otherwise the value must be an integer from 1 through 16 inclusive.
 */
export function validateDistanceLock(value: unknown): number {
  if (value === undefined) {
    return DEFAULT_DISTANCE_LOCK;
  }
  if (typeof value !== "number") {
    throw new TypeError(`Distance lock must be a number; received ${typeof value}`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError("Distance lock must be a finite number");
  }
  if (!Number.isInteger(value)) {
    throw new RangeError("Distance lock must be an integer");
  }
  if (value < MIN_DISTANCE_LOCK || value > MAX_DISTANCE_LOCK) {
    throw new RangeError(
      `Distance lock must be between ${MIN_DISTANCE_LOCK} and ${MAX_DISTANCE_LOCK}; received ${value}`,
    );
  }
  return value;
}

/**
 * Resolves a user-supplied distance-lock value: rounds finite numbers to the
 * nearest integer and clamps into the supported 1-16 range. Undefined uses
 * the default 8.
 */
export function clampDistanceLock(value: unknown): number {
  if (value === undefined) {
    return DEFAULT_DISTANCE_LOCK;
  }
  if (typeof value !== "number") {
    throw new TypeError(`Distance lock must be a number; received ${typeof value}`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError("Distance lock must be a finite number");
  }
  const rounded = Math.round(value);
  return Math.min(MAX_DISTANCE_LOCK, Math.max(MIN_DISTANCE_LOCK, rounded));
}

/**
 * Rejects a hit distance that is invalid or exceeds the validated lock.
 * Distances exactly equal to the lock are accepted.
 */
export function checkDistanceLock(
  distance: unknown,
  maxDistance: unknown = DEFAULT_DISTANCE_LOCK,
): DistanceLockResult {
  let lock: number;
  try {
    lock = validateDistanceLock(maxDistance);
  } catch (error) {
    return Object.freeze({
      ok: false,
      code: "invalid_distance_lock" as const,
      message: errorMessage(error),
    });
  }
  if (typeof distance !== "number" || !Number.isFinite(distance) || distance < 0) {
    return Object.freeze({
      ok: false,
      code: "invalid_distance" as const,
      message: "Hit distance must be a non-negative finite number",
    });
  }
  if (distance > lock) {
    return Object.freeze({
      ok: false,
      code: "beyond_distance_lock" as const,
      message: `Hit distance ${distance} exceeds the selection distance lock ${lock}`,
      distance,
      maxDistance: lock,
    });
  }
  return Object.freeze({ ok: true, distance, maxDistance: lock });
}

function cornerTargetFailure(code: string, message: string): CornerTargetResult {
  return Object.freeze({ ok: false, code, message });
}

/**
 * Resolves a corner-tool target from an adapter raycast result. Uses the hit
 * block's own location (never a guessed adjacent position), validates the
 * block id/location/face, and enforces the optional hit distance lock.
 */
export function resolveCornerTargetFromHit(
  hit: unknown,
  options: CornerTargetOptions = {},
): CornerTargetResult {
  if (!isObjectRecord(hit)) {
    return cornerTargetFailure("invalid_hit", "Raycast hit must be an object");
  }
  const okValue: unknown = Reflect.get(hit, "ok");
  if (okValue === false) {
    const rawCode: unknown = Reflect.get(hit, "code");
    const rawMessage: unknown = Reflect.get(hit, "message");
    const code =
      typeof rawCode === "string" && rawCode.trim().length > 0 ? rawCode : "raycast_failed";
    const message =
      typeof rawMessage === "string" && rawMessage.length > 0 ? rawMessage : "Raycast failed";
    return cornerTargetFailure(code, message);
  }
  if (okValue !== true) {
    return cornerTargetFailure("invalid_hit", "Raycast hit must declare ok as true or false");
  }

  const rawBlockId: unknown = Reflect.get(hit, "blockId");
  if (typeof rawBlockId !== "string" || rawBlockId.trim().length === 0) {
    return cornerTargetFailure("invalid_hit", "Raycast hit must include a non-empty blockId");
  }
  let location: BlockPosition;
  try {
    location = normalizeBlockPosition(Reflect.get(hit, "location"), "raycast hit location");
  } catch (error) {
    return cornerTargetFailure("invalid_hit_location", errorMessage(error));
  }
  const rawFace: unknown = Reflect.get(hit, "face");
  if (rawFace !== undefined && typeof rawFace !== "string") {
    return cornerTargetFailure("invalid_hit", "Raycast hit face must be a string when present");
  }
  if (!isObjectRecord(options)) {
    return cornerTargetFailure("invalid_options", "Corner target options must be an object");
  }

  let maxDistance: number;
  try {
    maxDistance = validateDistanceLock(Reflect.get(options, "maxDistance"));
  } catch (error) {
    return cornerTargetFailure("invalid_distance_lock", errorMessage(error));
  }

  const optionDistance: unknown = Reflect.get(options, "distance");
  const hitDistance: unknown = Reflect.get(hit, "distance");
  const rawDistance = optionDistance !== undefined ? optionDistance : hitDistance;
  let distance: number | undefined;
  if (rawDistance !== undefined) {
    const checked = checkDistanceLock(rawDistance, maxDistance);
    if (!checked.ok) {
      return cornerTargetFailure(checked.code, checked.message);
    }
    distance = checked.distance;
  }

  const target: CornerTarget = Object.freeze({
    blockId: rawBlockId.trim(),
    location,
    ...(typeof rawFace === "string" ? { face: rawFace } : {}),
  });
  return Object.freeze({
    ok: true,
    target,
    maxDistance,
    ...(distance !== undefined ? { distance } : {}),
  });
}

function setCornerFailure(
  code: "invalid_corner" | "invalid_position" | "invalid_dimension",
  message: string,
): SetCornerResult {
  return Object.freeze({ ok: false, code, message });
}

function replacementFailure(
  code: "invalid_corner" | "invalid_position" | "invalid_state",
  message: string,
): CornerReplacementResult {
  return Object.freeze({ ok: false, code, message });
}

/**
 * Pure Pos1/Pos2 selection state with optional dimension binding. Every
 * mutation validates inputs before changing state; snapshots are frozen.
 */
export class SelectionState {
  private dimensionId: string | undefined;
  private pos1: BlockPosition | undefined;
  private pos2: BlockPosition | undefined;

  constructor(dimensionId?: string) {
    if (dimensionId !== undefined) {
      if (typeof dimensionId !== "string") {
        throw new TypeError("Selection dimensionId must be a string");
      }
      const trimmed = dimensionId.trim();
      if (trimmed.length === 0) {
        throw new Error("Selection dimensionId must be a non-empty string");
      }
      this.dimensionId = trimmed;
    }
  }

  getState(): SelectionSnapshot {
    return Object.freeze({
      ...(this.dimensionId !== undefined ? { dimensionId: this.dimensionId } : {}),
      ...(this.pos1 !== undefined ? { pos1: this.pos1 } : {}),
      ...(this.pos2 !== undefined ? { pos2: this.pos2 } : {}),
    });
  }

  isEmpty(): boolean {
    return this.pos1 === undefined && this.pos2 === undefined;
  }

  getCorner(corner: SelectionCorner): BlockPosition | undefined {
    if (corner === "pos1") {
      return this.pos1;
    }
    if (corner === "pos2") {
      return this.pos2;
    }
    return undefined;
  }

  getBounds(): BlockBounds | undefined {
    const pos1 = this.pos1;
    const pos2 = this.pos2;
    if (pos1 === undefined || pos2 === undefined) {
      return undefined;
    }
    return normalizeBlockBounds({ min: pos1, max: pos2 });
  }

  getSelection(): SelectionResult {
    const pos1 = this.pos1;
    const pos2 = this.pos2;
    const missing: SelectionCorner[] = [];
    if (pos1 === undefined) {
      missing.push("pos1");
    }
    if (pos2 === undefined) {
      missing.push("pos2");
    }
    if (pos1 === undefined || pos2 === undefined || missing.length > 0) {
      const code = missing.length === 2 ? "missing_selection" : "incomplete_selection";
      const message =
        missing.length === 2
          ? "No selection corners are set"
          : `Selection is missing ${missing.join(", ")}`;
      return Object.freeze({
        ok: false,
        code,
        message,
        missing: Object.freeze(missing),
      });
    }
    const bounds = normalizeBlockBounds({ min: pos1, max: pos2 });
    const size = Object.freeze({
      x: bounds.max.x - bounds.min.x + 1,
      y: bounds.max.y - bounds.min.y + 1,
      z: bounds.max.z - bounds.min.z + 1,
    });
    const volume = calculateBoundsVolume(bounds);
    return Object.freeze({
      ok: true,
      pos1,
      pos2,
      bounds,
      min: bounds.min,
      max: bounds.max,
      size,
      volume,
      ...(this.dimensionId !== undefined ? { dimensionId: this.dimensionId } : {}),
    });
  }

  setCorner(corner: unknown, position: unknown, dimensionId?: unknown): SetCornerResult {
    if (corner !== "pos1" && corner !== "pos2") {
      return setCornerFailure(
        "invalid_corner",
        'Selection corner must be "pos1" or "pos2"',
      );
    }
    let normalizedPosition: BlockPosition;
    try {
      normalizedPosition = normalizeBlockPosition(position, "selection position");
    } catch (error) {
      return setCornerFailure("invalid_position", errorMessage(error));
    }

    let requestedDimension: string | undefined;
    if (dimensionId !== undefined) {
      if (typeof dimensionId !== "string") {
        return setCornerFailure("invalid_dimension", "Selection dimensionId must be a string");
      }
      const trimmed = dimensionId.trim();
      if (trimmed.length === 0) {
        return setCornerFailure(
          "invalid_dimension",
          "Selection dimensionId must be a non-empty string",
        );
      }
      requestedDimension = trimmed;
    }

    let notice: SelectionNotice | undefined;
    if (requestedDimension !== undefined) {
      const previousDimension = this.dimensionId;
      if (previousDimension !== undefined && previousDimension !== requestedDimension) {
        const clearedCorners: SelectionCorner[] = [];
        if (this.pos1 !== undefined) {
          clearedCorners.push("pos1");
        }
        if (this.pos2 !== undefined) {
          clearedCorners.push("pos2");
        }
        this.pos1 = undefined;
        this.pos2 = undefined;
        this.dimensionId = requestedDimension;
        const cleared = clearedCorners.length > 0;
        notice = Object.freeze({
          code: "dimension_changed" as const,
          message: cleared
            ? `Dimension changed from ${previousDimension} to ${requestedDimension}; previous selection cleared.`
            : `Dimension changed from ${previousDimension} to ${requestedDimension}; no previous selection carried over.`,
          previousDimensionId: previousDimension,
          dimensionId: requestedDimension,
          clearedCorners: Object.freeze(clearedCorners),
        });
      } else if (previousDimension === undefined) {
        this.dimensionId = requestedDimension;
      }
    }

    const existing = corner === "pos1" ? this.pos1 : this.pos2;
    const replaced = existing !== undefined && !blockPositionsEqual(existing, normalizedPosition);
    if (corner === "pos1") {
      this.pos1 = normalizedPosition;
    } else {
      this.pos2 = normalizedPosition;
    }
    return Object.freeze({
      ok: true,
      corner,
      position: normalizedPosition,
      replaced,
      ...(replaced && existing !== undefined ? { previousPosition: existing } : {}),
      state: this.getState(),
      ...(notice !== undefined ? { notice } : {}),
    });
  }

  clear(): void {
    this.dimensionId = undefined;
    this.pos1 = undefined;
    this.pos2 = undefined;
  }
}

/**
 * Pure replacement check for UIs that want to confirm overwriting a corner at
 * a different position. Same-position updates do not require confirmation.
 */
export function checkCornerReplacement(
  currentState: unknown,
  corner: unknown,
  position: unknown,
): CornerReplacementResult {
  if (corner !== "pos1" && corner !== "pos2") {
    return replacementFailure(
      "invalid_corner",
      'Selection corner must be "pos1" or "pos2"',
    );
  }
  let next: BlockPosition;
  try {
    next = normalizeBlockPosition(position, "selection position");
  } catch (error) {
    return replacementFailure("invalid_position", errorMessage(error));
  }
  if (!isObjectRecord(currentState)) {
    return replacementFailure("invalid_state", "Selection snapshot must be an object");
  }
  const rawCurrent: unknown = Reflect.get(currentState, corner);
  let current: BlockPosition | undefined;
  if (rawCurrent !== undefined) {
    try {
      current = normalizeBlockPosition(rawCurrent, "selection snapshot corner");
    } catch (error) {
      return replacementFailure("invalid_state", errorMessage(error));
    }
  }
  const samePosition = current !== undefined && blockPositionsEqual(current, next);
  const replacesExisting = current !== undefined && !samePosition;
  return Object.freeze({
    ok: true,
    corner,
    next,
    ...(current !== undefined ? { current } : {}),
    samePosition,
    replacesExisting,
    requiresConfirmation: replacesExisting,
  });
}
