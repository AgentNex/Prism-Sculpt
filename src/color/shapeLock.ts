/**
 * Shape Lock candidate filtering and exact state preservation. Pure module:
 * it consumes the runtime registry's verified metadata/capabilities; it never
 * infers family or state compatibility from identifiers or colour records.
 */
import type { BlockLibrary } from "../blocks/library.js";
import type { ColorCandidate } from "../blocks/types.js";

export interface ShapeLockFilterSuccess {
  readonly ok: true;
  readonly fromId: string;
  readonly familyKey: string;
  readonly stateKeys: readonly string[];
  readonly candidates: readonly ColorCandidate[];
}

export interface ShapeLockFilterFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type ShapeLockFilterResult = ShapeLockFilterSuccess | ShapeLockFilterFailure;

export type ShapeLockStateValue = string | number | boolean;

export interface ShapeLockSelection {
  readonly blockId: string;
  readonly states?: Readonly<Record<string, ShapeLockStateValue>>;
}

export interface ShapeLockResolveSuccess extends ShapeLockFilterSuccess {
  readonly states?: Readonly<Record<string, ShapeLockStateValue>>;
  readonly original: ShapeLockSelection;
}

export interface ShapeLockResolveFailure extends ShapeLockFilterFailure {
  readonly preserveOriginal: true;
  readonly original: ShapeLockSelection;
}

export type ShapeLockResolveResult = ShapeLockResolveSuccess | ShapeLockResolveFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failure(code: string, message: string): ShapeLockFilterFailure {
  return Object.freeze({ ok: false as const, code, message });
}

/**
 * Filters verified colour candidates to those whose family and state keys are
 * compatible with the source block. Candidates must already be registered,
 * available and color_verified; Shape Lock adds its own metadata checks.
 */
export function filterShapeLockCandidates(
  library: BlockLibrary,
  fromId: string,
  candidates?: unknown,
): ShapeLockFilterResult {
  if (typeof library !== "object" || library === null) {
    throw new TypeError("Shape Lock requires a block library");
  }
  if (typeof fromId !== "string" || fromId.length === 0) {
    return failure("invalid_id", "Shape Lock requires a source block identifier");
  }
  const fromRecord = library.getBlockRecord(fromId);
  if (fromRecord === undefined) {
    return failure("not_found", `Source block ${fromId} is not registered`);
  }
  if (!fromRecord.available) {
    return failure("unavailable", `Source block ${fromId} is unavailable`);
  }
  if (!fromRecord.metadataVerified || fromRecord.metadata === undefined) {
    return failure(
      "metadata_unverified",
      `Source block ${fromId} has no verified shape metadata; Shape Lock is not eligible`,
    );
  }
  const familyKey = fromRecord.metadata.familyKey;
  const stateKeys = fromRecord.metadata.stateKeys;
  if (
    typeof familyKey !== "string" ||
    familyKey.length === 0 ||
    !Array.isArray(stateKeys) ||
    stateKeys.length === 0
  ) {
    return failure(
      "shape_lock_unverified",
      `Source block ${fromId} has no verified family and state keys; Shape Lock is not eligible`,
    );
  }

  const pool = candidates === undefined ? library.getColorCandidates() : candidates;
  if (!Array.isArray(pool)) {
    throw new TypeError("Shape Lock candidates must be an array");
  }
  const compatible: ColorCandidate[] = [];
  for (const candidate of pool) {
    if (!isPlainObject(candidate) || typeof candidate.id !== "string") {
      throw new TypeError("Shape Lock candidates must have string ids");
    }
    if (candidate.id === fromRecord.id) {
      continue;
    }
    const check = library.checkShapeLock(fromRecord.id, candidate.id);
    if (check.ok) {
      compatible.push(candidate as unknown as ColorCandidate);
    }
  }
  if (compatible.length === 0) {
    return failure(
      "no_compatible_candidate",
      `No compatible Shape Lock candidate exists for ${fromRecord.id}; the original block is preserved`,
    );
  }
  return Object.freeze({
    ok: true as const,
    fromId: fromRecord.id,
    familyKey,
    stateKeys: Object.freeze([...stateKeys]),
    candidates: Object.freeze(compatible),
  });
}

function isStateValue(value: unknown): value is ShapeLockStateValue {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/**
 * Resolves a Shape Lock selection. When no compatible candidate exists the
 * original selection is preserved and the reason is reported. Compatible state
 * values are copied exactly (never coerced) and unknown state keys are rejected.
 */
export function resolveShapeLockSelection(
  library: BlockLibrary,
  fromId: string,
  candidates: unknown,
  selection: ShapeLockSelection,
): ShapeLockResolveResult {
  if (!isPlainObject(selection) || typeof selection.blockId !== "string") {
    throw new TypeError("Shape Lock selection must have a blockId");
  }
  const filtered = filterShapeLockCandidates(library, fromId, candidates);
  if (!filtered.ok) {
    return Object.freeze({
      ...filtered,
      preserveOriginal: true as const,
      original: selection,
    });
  }

  let states: Readonly<Record<string, ShapeLockStateValue>> | undefined;
  if (selection.states !== undefined) {
    if (!isPlainObject(selection.states)) {
      return Object.freeze({
        ok: false as const,
        code: "invalid_states",
        message: "Shape Lock states must be an object",
        preserveOriginal: true as const,
        original: selection,
      });
    }
    const allowed = new Set(filtered.stateKeys);
    const copied: Record<string, ShapeLockStateValue> = {};
    for (const key of Object.keys(selection.states)) {
      if (!allowed.has(key)) {
        return Object.freeze({
          ok: false as const,
          code: "state_key_mismatch",
          message: `Shape Lock state key ${key} is not verified for ${filtered.fromId}`,
          preserveOriginal: true as const,
          original: selection,
        });
      }
      const value = selection.states[key];
      if (!isStateValue(value)) {
        return Object.freeze({
          ok: false as const,
          code: "invalid_state_value",
          message: `Shape Lock state ${key} must be a string, boolean or finite number`,
          preserveOriginal: true as const,
          original: selection,
        });
      }
      copied[key] = value;
    }
    states = Object.freeze(copied);
  }

  return Object.freeze({
    ok: true as const,
    fromId: filtered.fromId,
    familyKey: filtered.familyKey,
    stateKeys: filtered.stateKeys,
    candidates: filtered.candidates,
    ...(states !== undefined ? { states } : {}),
    original: selection,
  });
}
