/**
 * Pure transaction engine for bounded sliced world edits with memory-structure
 * snapshots and undo/redo. World access happens exclusively through injected
 * ports; this module has no Minecraft imports.
 *
 * Lifecycle:
 * - startFill runs all safety/registry/availability/chunk guards, saves a
 *   before snapshot, then queues a bounded chunk-sliced generator job.
 * - Each runTick advances at most one bounded batch. Completion saves an after
 *   snapshot and records history; a later tick finalizes.
 * - Failures before the before snapshot never mutate. Mid-job failures and
 *   cancellation roll back via the before snapshot. If rollback fails, the
 *   before snapshot is preserved, a recovery after snapshot is attempted, and
 *   a partial history entry is recorded so recovery is never silently lost.
 * - Undo/redo restore snapshots through the port and move history pointers
 *   only after a successful restore.
 */
import {
  DEFAULT_WORK_SLICE_CONFIG,
  validateWorkSliceConfig,
  type WorkSliceConfig,
} from "./config.js";
import { JobQueue } from "./jobQueue.js";
import {
  TransactionHistory,
  type TransactionEntry,
} from "./undo.js";
import {
  checkBlockForFeature,
  checkBoundsSafety,
  checkCancellation,
  checkChunkStatus,
  checkCreativePermission,
  checkHeightSafety,
  checkSelection,
  validateBlockIdentifier,
  type ResolvedSafetyLimits,
} from "./safety.js";
import {
  iterateWorkBatches,
  type WorkBatch,
} from "../geometry/chunkSlicer.js";
import {
  normalizeHeightRange,
  type BlockBounds,
  type BlockPosition,
} from "../geometry/bounds.js";

// ---------------------------------------------------------------------------
// Public contracts
// ---------------------------------------------------------------------------

export interface FillPorts {
  getHeightRange(dimensionId: string): unknown;
  checkChunks(dimensionId: string, bounds: BlockBounds): unknown;
  isBlockAvailable(blockId: string): unknown;
  setBlock(dimensionId: string, position: BlockPosition, blockId: string): unknown;
  saveStructure(identifier: string, dimensionId: string, bounds: BlockBounds): unknown;
  placeStructure(identifier: string, dimensionId: string, min: BlockPosition): unknown;
  deleteStructure(identifier: string): unknown;
}

export interface TransactionEngineOptions {
  readonly workSliceConfig?: WorkSliceConfig;
  readonly maxEntries?: number;
}

export interface EngineFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export interface FillFailureInfo {
  readonly code: string;
  readonly message: string;
}

export interface CleanupError {
  readonly id: string;
  readonly code: string;
  readonly message: string;
}

export interface FillProgress {
  readonly processed: number;
  readonly total: number;
}

export interface FillStarted {
  readonly ok: true;
  readonly transactionId: string;
  readonly jobId: string;
  readonly label: string;
  readonly blockId: string;
  readonly dimensionId: string;
  readonly bounds: BlockBounds;
  readonly volume: number;
  readonly heightClamped: boolean;
  readonly warning?: string;
  readonly limits: ResolvedSafetyLimits;
}

export interface FillSuccessOutcome {
  readonly ok: true;
  readonly status: "completed";
  readonly transactionId: string;
  readonly jobId: string;
  readonly blockId: string;
  readonly dimensionId: string;
  readonly applied: number;
  readonly volume: number;
  readonly bounds: BlockBounds;
  readonly heightClamped: boolean;
  readonly warning?: string;
  readonly entry: TransactionEntry;
  readonly deletedSnapshotIds: readonly string[];
  readonly cleanupErrors: readonly CleanupError[];
}

export interface FillRolledBackOutcome {
  readonly ok: false;
  readonly status: "rolled_back";
  readonly code: string;
  readonly message: string;
  readonly transactionId: string;
  readonly jobId: string;
  readonly blockId: string;
  readonly dimensionId: string;
  readonly applied: number;
  readonly volume: number;
  readonly bounds: BlockBounds;
  readonly heightClamped: boolean;
  readonly warning?: string;
  readonly rolledBack: true;
  readonly partial: false;
  readonly deletedSnapshotIds: readonly string[];
  readonly cleanupErrors: readonly CleanupError[];
}

export interface FillPartialOutcome {
  readonly ok: false;
  readonly status: "partial";
  readonly code: "rollback_failed";
  readonly message: string;
  readonly transactionId: string;
  readonly jobId: string;
  readonly blockId: string;
  readonly dimensionId: string;
  readonly applied: number;
  readonly volume: number;
  readonly bounds: BlockBounds;
  readonly heightClamped: boolean;
  readonly warning?: string;
  readonly rolledBack: false;
  readonly partial: true;
  readonly cause: FillFailureInfo;
  readonly rollbackError: FillFailureInfo;
  readonly recoverySnapshotId: string;
  readonly recoveryAfterSnapshotId?: string;
  readonly recoveryAfterError?: FillFailureInfo;
  readonly entry: TransactionEntry;
  readonly deletedSnapshotIds: readonly string[];
  readonly cleanupErrors: readonly CleanupError[];
}

export type FillOutcome =
  | FillSuccessOutcome
  | FillRolledBackOutcome
  | FillPartialOutcome;

export interface EngineTickResult {
  readonly steps: number;
  readonly idle: boolean;
  readonly outcome?: FillOutcome;
}

export interface HistoryRequest {
  readonly gameMode: unknown;
  readonly dimensionId: unknown;
}

export interface HistorySuccess {
  readonly ok: true;
  readonly direction: "undo" | "redo";
  readonly entry: TransactionEntry;
  readonly restoredSnapshotId: string;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export type HistoryResult = HistorySuccess | EngineFailure;

export interface HistoryPreviewSuccess {
  readonly ok: true;
  readonly direction: "undo" | "redo";
  readonly entry: TransactionEntry;
  readonly restoredSnapshotId: string;
}

export type HistoryPreviewResult = HistoryPreviewSuccess | EngineFailure;

export interface HistoryJobTick {
  readonly phase: "starting" | "finished";
  readonly direction: "undo" | "redo";
  readonly result?: HistoryResult;
}

export interface ClearHistorySuccess {
  readonly ok: true;
  readonly snapshotIds: readonly string[];
  readonly cleanupErrors: readonly CleanupError[];
}

export type ClearHistoryResult = ClearHistorySuccess | EngineFailure;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface ActiveFill {
  jobId: string;
  readonly transactionId: string;
  readonly beforeStructureId: string;
  readonly afterStructureId: string;
  readonly dimensionId: string;
  readonly blockId: string;
  readonly label: string;
  readonly bounds: BlockBounds;
  readonly heightClamped: boolean;
  readonly warning: string | undefined;
  readonly volume: number;
  readonly sliceConfig: WorkSliceConfig;
  readonly isCancelled: (() => unknown) | undefined;
  readonly blockMap: ReadonlyMap<string, string> | undefined;
  applied: number;
  finalOutcome: FillOutcome | undefined;
}

const REQUIRED_PORT_METHODS = [
  "getHeightRange",
  "checkChunks",
  "isBlockAvailable",
  "setBlock",
  "saveStructure",
  "placeStructure",
  "deleteStructure",
] as const;

function isRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : String(error);
}

function failure(code: string, message: string): EngineFailure {
  return Object.freeze({ ok: false, code, message });
}

function isOkResult(value: unknown): boolean {
  return isRecord(value) && Reflect.get(value, "ok") === true;
}

function parsePortFailure(
  value: unknown,
  fallbackCode: string,
  fallbackMessage: string,
): FillFailureInfo {
  if (isRecord(value)) {
    const rawCode: unknown = Reflect.get(value, "code");
    const rawMessage: unknown = Reflect.get(value, "message");
    return Object.freeze({
      code:
        typeof rawCode === "string" && rawCode.length > 0
          ? rawCode
          : fallbackCode,
      message:
        typeof rawMessage === "string" && rawMessage.length > 0
          ? rawMessage
          : fallbackMessage,
    });
  }
  return Object.freeze({ code: fallbackCode, message: fallbackMessage });
}

function resolveDimensionId(value: unknown): string | EngineFailure {
  if (typeof value !== "string") {
    return failure("invalid_dimension", "Dimension identifier must be a non-empty string");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return failure("invalid_dimension", "Dimension identifier must be a non-empty string");
  }
  return trimmed;
}

function resolveLabel(value: unknown): string | EngineFailure {
  if (value === undefined) {
    return "Fill selection";
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return failure("invalid_label", "Fill label must be a non-empty string");
  }
  return value.trim();
}

interface BlockMapEntry {
  readonly key: string;
  readonly position: BlockPosition;
  readonly blockId: string;
}

function parseBlockMap(
  raw: unknown,
): { readonly entries: readonly BlockMapEntry[] } | EngineFailure {
  if (!isRecord(raw)) {
    return failure("invalid_block_map", "blockMap must be an object of 'x,y,z' block ids");
  }
  const entries: BlockMapEntry[] = [];
  const seen = new Set<string>();
  for (const [rawKey, rawValue] of Object.entries(raw)) {
    const match = /^(-?\d+),(-?\d+),(-?\d+)$/.exec(rawKey);
    if (match === null) {
      return failure(
        "invalid_block_map_position",
        `blockMap key ${rawKey} must be a canonical 'x,y,z' integer position`,
      );
    }
    const x = Number(match[1]);
    const y = Number(match[2]);
    const z = Number(match[3]);
    if (
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      !Number.isSafeInteger(z) ||
      `${x},${y},${z}` !== rawKey
    ) {
      return failure(
        "invalid_block_map_position",
        `blockMap key ${rawKey} must be a canonical 'x,y,z' integer position`,
      );
    }
    if (seen.has(rawKey)) {
      return failure("invalid_block_map_position", `blockMap has duplicate key ${rawKey}`);
    }
    seen.add(rawKey);
    const identifier = validateBlockIdentifier(rawValue);
    if (!identifier.ok) {
      return failure(identifier.code, identifier.message);
    }
    entries.push(
      Object.freeze({
        key: rawKey,
        position: Object.freeze({ x, y, z }),
        blockId: identifier.id,
      }),
    );
  }
  return { entries: Object.freeze(entries) };
}

function isPositionWithinBounds(position: BlockPosition, bounds: BlockBounds): boolean {
  return (
    position.x >= bounds.min.x &&
    position.x <= bounds.max.x &&
    position.y >= bounds.min.y &&
    position.y <= bounds.max.y &&
    position.z >= bounds.min.z &&
    position.z <= bounds.max.z
  );
}

function positionKey(position: BlockPosition): string {
  return `${position.x},${position.y},${position.z}`;
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export class TransactionEngine {
  readonly history: TransactionHistory;
  private readonly ports: FillPorts;
  private readonly defaultSliceConfig: WorkSliceConfig;
  private readonly queue: JobQueue;
  private activeFill: ActiveFill | undefined;
  private lastFillOutcome: FillOutcome | undefined;

  constructor(ports: FillPorts, options: TransactionEngineOptions = {}) {
    if (!isRecord(ports)) {
      throw new TypeError("TransactionEngine ports must be an object");
    }
    for (const method of REQUIRED_PORT_METHODS) {
      const candidate: unknown = Reflect.get(ports, method);
      if (typeof candidate !== "function") {
        throw new TypeError(`TransactionEngine ports must provide ${method}()`);
      }
    }
    this.ports = ports;

    if (!isRecord(options)) {
      throw new TypeError("TransactionEngine options must be an object");
    }
    const rawSliceConfig: unknown = Reflect.get(options, "workSliceConfig");
    if (rawSliceConfig === undefined) {
      this.defaultSliceConfig = DEFAULT_WORK_SLICE_CONFIG;
    } else {
      if (!isRecord(rawSliceConfig)) {
        throw new TypeError(
          "workSliceConfig must be a slice config object with positive integer x, y, z, and maxBlocksPerTick",
        );
      }
      try {
        this.defaultSliceConfig = validateWorkSliceConfig({
          x: Number(Reflect.get(rawSliceConfig, "x")),
          y: Number(Reflect.get(rawSliceConfig, "y")),
          z: Number(Reflect.get(rawSliceConfig, "z")),
          maxBlocksPerTick: Number(Reflect.get(rawSliceConfig, "maxBlocksPerTick")),
        });
      } catch (error) {
        throw new RangeError(`Invalid slice config: ${errorMessage(error)}`);
      }
    }

    const rawMaxEntries: unknown = Reflect.get(options, "maxEntries");
    this.history =
      rawMaxEntries === undefined
        ? new TransactionHistory()
        : new TransactionHistory({ maxEntries: rawMaxEntries as number });
    this.queue = new JobQueue({ maxStepsPerTick: 1 });
  }

  hasActiveFill(): boolean {
    return this.activeFill !== undefined;
  }

  getLastFillOutcome(): FillOutcome | undefined {
    return this.lastFillOutcome;
  }

  canUndo(): boolean {
    return this.history.canUndo();
  }

  canRedo(): boolean {
    return this.history.canRedo();
  }

  // -------------------------------------------------------------------------
  // Fill lifecycle
  // -------------------------------------------------------------------------

  startFill(request: unknown): FillStarted | EngineFailure {
    if (!isRecord(request)) {
      return failure("invalid_request", "Fill request must be an object");
    }
    if (this.activeFill !== undefined) {
      return failure(
        "fill_in_progress",
        "Another fill is already running; wait for completion or cancel it first",
      );
    }

    const permission = checkCreativePermission(Reflect.get(request, "gameMode"));
    if (!permission.ok) {
      return failure(permission.code, permission.message);
    }

    const identifier = validateBlockIdentifier(Reflect.get(request, "blockId"));
    if (!identifier.ok) {
      return failure(identifier.code, identifier.message);
    }

    const dimensionId = resolveDimensionId(Reflect.get(request, "dimensionId"));
    if (typeof dimensionId !== "string") {
      return dimensionId;
    }

    const label = resolveLabel(Reflect.get(request, "label"));
    if (typeof label !== "string") {
      return label;
    }

    const cancellation = checkCancellation(Reflect.get(request, "cancelled"));
    if (!cancellation.ok) {
      return failure(cancellation.code, cancellation.message);
    }

    const rawIsCancelled: unknown = Reflect.get(request, "isCancelled");
    if (rawIsCancelled !== undefined && typeof rawIsCancelled !== "function") {
      return failure(
        "invalid_cancellation_callback",
        "isCancelled must be a function returning a boolean when supplied",
      );
    }
    const isCancelled =
      typeof rawIsCancelled === "function"
        ? (): unknown => Reflect.apply(rawIsCancelled, undefined, [])
        : undefined;

    const rawSliceConfig: unknown = Reflect.get(request, "sliceConfig");
    let sliceConfig: WorkSliceConfig;
    if (rawSliceConfig === undefined) {
      sliceConfig = this.defaultSliceConfig;
    } else {
      try {
        if (!isRecord(rawSliceConfig)) {
          throw new Error("Slice config must be an object");
        }
        sliceConfig = validateWorkSliceConfig({
          x: Number(Reflect.get(rawSliceConfig, "x")),
          y: Number(Reflect.get(rawSliceConfig, "y")),
          z: Number(Reflect.get(rawSliceConfig, "z")),
          maxBlocksPerTick: Number(Reflect.get(rawSliceConfig, "maxBlocksPerTick")),
        });
      } catch (error) {
        return failure("invalid_slice_config", `Invalid slice config: ${errorMessage(error)}`);
      }
    }

    const rawBounds: unknown = Reflect.get(request, "bounds");
    const rawSelection: unknown = Reflect.get(request, "selection");
    let boundsInput: unknown;
    if (rawBounds === undefined) {
      if (rawSelection === undefined) {
        return failure(
          "missing_selection",
          "No bounds were supplied and no selection corners are set; set Pos1 and Pos2 first",
        );
      }
      const selection = checkSelection(rawSelection);
      if (!selection.ok) {
        return failure(selection.code, selection.message);
      }
      boundsInput = selection.bounds;
    } else {
      if (rawSelection !== undefined) {
        const selection = checkSelection(rawSelection);
        if (!selection.ok) {
          return failure(selection.code, selection.message);
        }
      }
      boundsInput = rawBounds;
    }

    let heightResult: unknown;
    try {
      heightResult = this.ports.getHeightRange(dimensionId);
    } catch (error) {
      return failure("height_range_failed", `Height range lookup failed: ${errorMessage(error)}`);
    }
    if (!isRecord(heightResult)) {
      return failure("height_range_failed", "Height range lookup did not return a structured result");
    }
    if (Reflect.get(heightResult, "ok") === false) {
      const heightFailure = parsePortFailure(
        heightResult,
        "height_range_failed",
        "Height range lookup failed",
      );
      return failure(heightFailure.code, heightFailure.message);
    }
    if (Reflect.get(heightResult, "ok") !== true) {
      return failure("height_range_failed", "Height range lookup must declare ok as true or false");
    }
    const height = checkHeightSafety(boundsInput, Reflect.get(heightResult, "heightRange"));
    if (!height.ok) {
      return failure(height.code, height.message);
    }

    const boundsSafety = checkBoundsSafety(height.bounds, Reflect.get(request, "limits"));
    if (!boundsSafety.ok) {
      return failure(boundsSafety.code, boundsSafety.message);
    }

    const rawBlockMap: unknown = Reflect.get(request, "blockMap");
    let blockMapEntries: readonly BlockMapEntry[] = [];
    if (rawBlockMap !== undefined) {
      const parsedMap = parseBlockMap(rawBlockMap);
      if ("ok" in parsedMap) {
        return parsedMap;
      }
      blockMapEntries = parsedMap.entries;
      for (const entry of blockMapEntries) {
        if (!isPositionWithinBounds(entry.position, boundsSafety.bounds)) {
          return failure(
            "block_map_out_of_bounds",
            `blockMap position ${entry.key} is outside the fill bounds`,
          );
        }
      }
    }

    let rawChunkStatus: unknown;
    try {
      rawChunkStatus = this.ports.checkChunks(dimensionId, boundsSafety.bounds);
    } catch (error) {
      return failure("chunk_check_failed", `Chunk load check failed: ${errorMessage(error)}`);
    }
    const chunkCheck = checkChunkStatus(rawChunkStatus);
    if (!chunkCheck.ok) {
      return failure(chunkCheck.code, chunkCheck.message);
    }

    let available: unknown;
    try {
      available = this.ports.isBlockAvailable(identifier.id);
    } catch (error) {
      return failure("availability_check_failed", `Block availability check failed: ${errorMessage(error)}`);
    }
    if (typeof available !== "boolean") {
      return failure(
        "availability_check_failed",
        "Block availability check must return a boolean",
      );
    }
    if (!available) {
      return failure(
        "block_unavailable",
        `Block ${identifier.id} is not available in this world`,
      );
    }
    const mapBlockIds = [
      ...new Set(blockMapEntries.map((entry) => entry.blockId)),
    ]
      .filter((blockId) => blockId !== identifier.id)
      .sort();
    for (const mapBlockId of mapBlockIds) {
      let mapAvailable: unknown;
      try {
        mapAvailable = this.ports.isBlockAvailable(mapBlockId);
      } catch (error) {
        return failure(
          "availability_check_failed",
          `Block availability check failed: ${errorMessage(error)}`,
        );
      }
      if (typeof mapAvailable !== "boolean") {
        return failure(
          "availability_check_failed",
          "Block availability check must return a boolean",
        );
      }
      if (!mapAvailable) {
        return failure(
          "block_unavailable",
          `Block ${mapBlockId} is not available in this world`,
        );
      }
    }
    const blockMap =
      blockMapEntries.length > 0
        ? new Map(blockMapEntries.map((entry) => [entry.key, entry.blockId] as const))
        : undefined;

    const rawFeature: unknown = Reflect.get(request, "feature");
    const rawBlockRecord: unknown = Reflect.get(request, "blockRecord");
    const rawBlockRecords: unknown = Reflect.get(request, "blockRecords");
    if (rawFeature !== undefined) {
      const featureCheck = checkBlockForFeature(rawBlockRecord, rawFeature);
      if (!featureCheck.ok) {
        return failure(featureCheck.code, featureCheck.message);
      }
    } else if (rawBlockRecord !== undefined && rawBlockRecord !== null) {
      const recordCheck = checkBlockForFeature(rawBlockRecord);
      if (!recordCheck.ok) {
        return failure(recordCheck.code, recordCheck.message);
      }
    }
    if (
      blockMapEntries.length > 0 &&
      (rawFeature !== undefined || rawBlockRecord !== undefined)
    ) {
      if (!isRecord(rawBlockRecords)) {
        return failure(
          "block_map_feature_unverified",
          "blockMap fills with feature or blockRecord requirements need a blockRecords map covering every distinct block ID",
        );
      }
      const distinctMapIds = [...new Set(blockMapEntries.map((entry) => entry.blockId))].sort();
      for (const mapBlockId of distinctMapIds) {
        if (!Object.prototype.hasOwnProperty.call(rawBlockRecords, mapBlockId)) {
          return failure(
            "block_map_feature_unverified",
            `blockMap block ${mapBlockId} has no registry record in blockRecords`,
          );
        }
        const mapRecord: unknown = Reflect.get(rawBlockRecords, mapBlockId);
        const mapCheck = checkBlockForFeature(mapRecord, rawFeature);
        if (!mapCheck.ok) {
          return failure(mapCheck.code, mapCheck.message);
        }
      }
    }

    const identifiers = this.history.reserveIdentifiers();
    let saveRaw: unknown;
    try {
      saveRaw = this.ports.saveStructure(
        identifiers.beforeStructureId,
        dimensionId,
        boundsSafety.bounds,
      );
    } catch (error) {
      return failure(
        "snapshot_before_failed",
        `Before snapshot failed (structure_save_failed): ${errorMessage(error)}`,
      );
    }
    if (!isOkResult(saveRaw)) {
      const saveFailure = parsePortFailure(
        saveRaw,
        "structure_save_failed",
        "Before memory snapshot could not be saved",
      );
      return failure(
        "snapshot_before_failed",
        `Before snapshot failed (${saveFailure.code}): ${saveFailure.message}`,
      );
    }

    const active: ActiveFill = {
      jobId: "",
      transactionId: identifiers.transactionId,
      beforeStructureId: identifiers.beforeStructureId,
      afterStructureId: identifiers.afterStructureId,
      dimensionId,
      blockId: identifier.id,
      label,
      bounds: boundsSafety.bounds,
      heightClamped: height.clamped,
      warning: height.warning,
      volume: boundsSafety.volume,
      sliceConfig,
      isCancelled,
      blockMap,
      applied: 0,
      finalOutcome: undefined,
    };
    const job = this.queue.submitJob(this.createActiveFillGenerator(active), { label });
    active.jobId = job.id;
    this.activeFill = active;

    return Object.freeze({
      ok: true,
      transactionId: active.transactionId,
      jobId: job.id,
      label: active.label,
      blockId: active.blockId,
      dimensionId: active.dimensionId,
      bounds: active.bounds,
      volume: active.volume,
      heightClamped: active.heightClamped,
      ...(active.warning !== undefined ? { warning: active.warning } : {}),
      limits: boundsSafety.limits,
    });
  }

  private isExternallyCancelled(active: ActiveFill): boolean {
    if (active.isCancelled === undefined) {
      return false;
    }
    try {
      return active.isCancelled() === true;
    } catch {
      // A failing cancellation callback is treated conservatively as cancel.
      return true;
    }
  }

  private applyBatch(active: ActiveFill, batch: WorkBatch): FillFailureInfo | undefined {
    for (const position of batch.positions) {
      const targetBlockId =
        active.blockMap?.get(positionKey(position)) ?? active.blockId;
      let raw: unknown;
      try {
        raw = this.ports.setBlock(active.dimensionId, position, targetBlockId);
      } catch (error) {
        return Object.freeze({
          code: "set_block_failed",
          message: errorMessage(error),
        });
      }
      if (!isRecord(raw)) {
        return Object.freeze({
          code: "invalid_set_block_result",
          message: `setBlock did not return a structured result at ${position.x},${position.y},${position.z}`,
        });
      }
      if (Reflect.get(raw, "ok") === true) {
        active.applied += 1;
        continue;
      }
      return parsePortFailure(
        raw,
        "set_block_failed",
        `setBlock failed at ${position.x},${position.y},${position.z}`,
      );
    }
    return undefined;
  }

  private trySaveStructure(
    identifier: string,
    dimensionId: string,
    bounds: BlockBounds,
  ): FillFailureInfo | undefined {
    let raw: unknown;
    try {
      raw = this.ports.saveStructure(identifier, dimensionId, bounds);
    } catch (error) {
      return Object.freeze({
        code: "structure_save_failed",
        message: errorMessage(error),
      });
    }
    if (isOkResult(raw)) {
      return undefined;
    }
    return parsePortFailure(
      raw,
      "structure_save_failed",
      `Memory snapshot ${identifier} could not be saved`,
    );
  }

  private tryPlaceStructure(
    identifier: string,
    dimensionId: string,
    min: BlockPosition,
  ): FillFailureInfo | undefined {
    let raw: unknown;
    try {
      raw = this.ports.placeStructure(identifier, dimensionId, min);
    } catch (error) {
      return Object.freeze({
        code: "structure_place_failed",
        message: errorMessage(error),
      });
    }
    if (isOkResult(raw)) {
      return undefined;
    }
    return parsePortFailure(
      raw,
      "structure_place_failed",
      `Memory snapshot ${identifier} could not be placed`,
    );
  }

  private deleteSnapshots(ids: readonly string[]): {
    readonly attempted: readonly string[];
    readonly errors: readonly CleanupError[];
  } {
    const attempted: string[] = [];
    const errors: CleanupError[] = [];
    for (const id of ids) {
      attempted.push(id);
      let raw: unknown;
      try {
        raw = this.ports.deleteStructure(id);
      } catch (error) {
        errors.push(
          Object.freeze({
            id,
            code: "structure_delete_failed",
            message: errorMessage(error),
          }),
        );
        continue;
      }
      if (isOkResult(raw)) {
        continue;
      }
      const cleanupFailure = parsePortFailure(
        raw,
        "structure_delete_failed",
        `Memory snapshot ${id} could not be deleted`,
      );
      errors.push(
        Object.freeze({
          id,
          code: cleanupFailure.code,
          message: cleanupFailure.message,
        }),
      );
    }
    return {
      attempted: Object.freeze(attempted),
      errors: Object.freeze(errors),
    };
  }

  private rollbackFailure(
    active: ActiveFill,
    cause: FillFailureInfo,
  ): FillRolledBackOutcome | FillPartialOutcome {
    const placeFailure = this.tryPlaceStructure(
      active.beforeStructureId,
      active.dimensionId,
      active.bounds.min,
    );

    if (placeFailure === undefined) {
      const cleanup = this.deleteSnapshots([active.beforeStructureId]);
      return Object.freeze({
        ok: false,
        status: "rolled_back",
        code: cause.code,
        message: `Fill failed (${cause.code}): ${cause.message}; rolled back to the before snapshot`,
        transactionId: active.transactionId,
        jobId: active.jobId,
        blockId: active.blockId,
        dimensionId: active.dimensionId,
        applied: active.applied,
        volume: active.volume,
        bounds: active.bounds,
        heightClamped: active.heightClamped,
        ...(active.warning !== undefined ? { warning: active.warning } : {}),
        rolledBack: true,
        partial: false,
        deletedSnapshotIds: cleanup.attempted,
        cleanupErrors: cleanup.errors,
      });
    }

    // Rollback failed: preserve the before snapshot, capture the current world
    // into an after recovery snapshot when possible, and record a partial entry.
    const recoveryFailure = this.trySaveStructure(
      active.afterStructureId,
      active.dimensionId,
      active.bounds,
    );
    const recoveryAfterSnapshotId =
      recoveryFailure === undefined ? active.afterStructureId : undefined;
    const recoveryAfterError = recoveryFailure;

    let entry: TransactionEntry;
    let cleanupAttempted: readonly string[];
    let cleanupErrors: readonly CleanupError[];
    try {
      const recorded = this.history.record({
        id: active.transactionId,
        label: active.label,
        dimensionId: active.dimensionId,
        bounds: active.bounds,
        beforeStructureId: active.beforeStructureId,
        afterStructureId: active.afterStructureId,
        partial: true,
      });
      entry = recorded.entry;
      const cleanup = this.deleteSnapshots(recorded.snapshotIdsToDelete);
      cleanupAttempted = cleanup.attempted;
      cleanupErrors = cleanup.errors;
    } catch {
      // History validation failure must never delete the recovery snapshot.
      cleanupAttempted = Object.freeze([]);
      cleanupErrors = Object.freeze([]);
      entry = Object.freeze({
        id: active.transactionId,
        label: active.label,
        dimensionId: active.dimensionId,
        bounds: active.bounds,
        beforeStructureId: active.beforeStructureId,
        afterStructureId: active.afterStructureId,
        partial: true,
      });
    }

    const recoveryNote =
      recoveryAfterSnapshotId !== undefined
        ? `Recovery after snapshot ${recoveryAfterSnapshotId} was saved.`
        : `Recovery after snapshot could not be saved (${recoveryAfterError?.code ?? "structure_save_failed"}).`;
    return Object.freeze({
      ok: false,
      status: "partial",
      code: "rollback_failed",
      message: `Rollback failed (${placeFailure.code}): ${placeFailure.message}; partial changes remain. Before snapshot ${active.beforeStructureId} was preserved. ${recoveryNote}`,
      transactionId: active.transactionId,
      jobId: active.jobId,
      blockId: active.blockId,
      dimensionId: active.dimensionId,
      applied: active.applied,
      volume: active.volume,
      bounds: active.bounds,
      heightClamped: active.heightClamped,
      ...(active.warning !== undefined ? { warning: active.warning } : {}),
      rolledBack: false,
      partial: true,
      cause: Object.freeze({ code: cause.code, message: cause.message }),
      rollbackError: Object.freeze({
        code: placeFailure.code,
        message: placeFailure.message,
      }),
      recoverySnapshotId: active.beforeStructureId,
      ...(recoveryAfterSnapshotId !== undefined ? { recoveryAfterSnapshotId } : {}),
      ...(recoveryAfterError !== undefined
        ? {
            recoveryAfterError: Object.freeze({
              code: recoveryAfterError.code,
              message: recoveryAfterError.message,
            }),
          }
        : {}),
      entry,
      deletedSnapshotIds: cleanupAttempted,
      cleanupErrors,
    });
  }

  private *createActiveFillGenerator(
    active: ActiveFill,
  ): Generator<FillProgress, void, void> {
    const batches = iterateWorkBatches(active.bounds, active.sliceConfig);
    for (const batch of batches) {
      if (this.isExternallyCancelled(active)) {
        active.finalOutcome = this.rollbackFailure(active, {
          code: "cancelled",
          message: "Fill was cancelled before completion",
        });
        return;
      }
      const batchFailure = this.applyBatch(active, batch);
      if (batchFailure !== undefined) {
        active.finalOutcome = this.rollbackFailure(active, batchFailure);
        return;
      }
      yield Object.freeze({ processed: active.applied, total: active.volume });
    }

    const afterSaveFailure = this.trySaveStructure(
      active.afterStructureId,
      active.dimensionId,
      active.bounds,
    );
    if (afterSaveFailure !== undefined) {
      active.finalOutcome = this.rollbackFailure(active, {
        code: "after_snapshot_failed",
        message: `After snapshot failed (${afterSaveFailure.code}): ${afterSaveFailure.message}; rolled back to the before snapshot`,
      });
      return;
    }

    const recorded = this.history.record({
      id: active.transactionId,
      label: active.label,
      dimensionId: active.dimensionId,
      bounds: active.bounds,
      beforeStructureId: active.beforeStructureId,
      afterStructureId: active.afterStructureId,
      partial: false,
    });
    const cleanup = this.deleteSnapshots(recorded.snapshotIdsToDelete);
    active.finalOutcome = Object.freeze({
      ok: true,
      status: "completed",
      transactionId: active.transactionId,
      jobId: active.jobId,
      blockId: active.blockId,
      dimensionId: active.dimensionId,
      applied: active.applied,
      volume: active.volume,
      bounds: active.bounds,
      heightClamped: active.heightClamped,
      ...(active.warning !== undefined ? { warning: active.warning } : {}),
      entry: recorded.entry,
      deletedSnapshotIds: Object.freeze([...recorded.snapshotIdsToDelete]),
      cleanupErrors: cleanup.errors,
    });
  }

  runTick(): EngineTickResult {
    const active = this.activeFill;
    if (active === undefined) {
      return Object.freeze({ steps: 0, idle: true });
    }
    const queueTick = this.queue.runTick();

    if (active.finalOutcome === undefined && queueTick.failedJobIds.includes(active.jobId)) {
      const jobSnapshot = this.queue.getJob(active.jobId);
      const jobMessage = jobSnapshot?.error?.message ?? "Fill job failed unexpectedly";
      active.finalOutcome = this.rollbackFailure(active, {
        code: "fill_job_failed",
        message: jobMessage,
      });
    }

    const outcome = active.finalOutcome;
    if (outcome !== undefined) {
      this.lastFillOutcome = outcome;
      this.activeFill = undefined;
      return Object.freeze({ steps: queueTick.steps, idle: true, outcome });
    }
    return Object.freeze({ steps: queueTick.steps, idle: false });
  }

  cancelActiveFill(): FillOutcome | EngineFailure {
    const active = this.activeFill;
    if (active === undefined) {
      return failure("no_active_fill", "There is no active fill to cancel");
    }
    this.queue.cancelJob(active.jobId);
    const outcome = this.rollbackFailure(active, {
      code: "cancelled",
      message: "Fill was cancelled before completion",
    });
    this.lastFillOutcome = outcome;
    this.activeFill = undefined;
    return outcome;
  }

  *createFillJobGenerator(): Generator<EngineTickResult, void, void> {
    if (this.activeFill === undefined) {
      return;
    }
    while (this.activeFill !== undefined) {
      const tick = this.runTick();
      if (!this.hasActiveFill()) {
        yield tick;
        return;
      }
      yield tick;
    }
  }

  // -------------------------------------------------------------------------
  // Undo / redo history operations
  // -------------------------------------------------------------------------

  private prepareHistory(
    direction: "undo" | "redo",
    request: unknown,
  ):
    | {
        readonly ok: true;
        readonly direction: "undo" | "redo";
        readonly entry: TransactionEntry;
        readonly dimensionId: string;
        readonly snapshotId: string;
      }
    | EngineFailure {
    if (this.activeFill !== undefined) {
      return failure(
        "fill_in_progress",
        `Cannot ${direction} while a fill is active; wait for it to finish or cancel it first`,
      );
    }
    if (!isRecord(request)) {
      return failure("invalid_request", "History request must be an object");
    }
    const permission = checkCreativePermission(Reflect.get(request, "gameMode"));
    if (!permission.ok) {
      return failure(permission.code, permission.message);
    }
    const dimensionId = resolveDimensionId(Reflect.get(request, "dimensionId"));
    if (typeof dimensionId !== "string") {
      return dimensionId;
    }

    const entry =
      direction === "undo" ? this.history.peekUndo() : this.history.peekRedo();
    if (entry === undefined) {
      return failure(
        direction === "undo" ? "nothing_to_undo" : "nothing_to_redo",
        direction === "undo"
          ? "There is no edit to undo"
          : "There is no edit to redo",
      );
    }
    if (entry.dimensionId !== dimensionId) {
      return failure(
        "dimension_mismatch",
        `Transaction ${entry.id} belongs to dimension ${entry.dimensionId}; it cannot be restored in ${dimensionId}`,
      );
    }

    let heightResult: unknown;
    try {
      heightResult = this.ports.getHeightRange(dimensionId);
    } catch (error) {
      return failure("height_range_failed", `Height range lookup failed: ${errorMessage(error)}`);
    }
    if (!isRecord(heightResult)) {
      return failure("height_range_failed", "Height range lookup did not return a structured result");
    }
    if (Reflect.get(heightResult, "ok") === false) {
      const heightFailure = parsePortFailure(
        heightResult,
        "height_range_failed",
        "Height range lookup failed",
      );
      return failure(heightFailure.code, heightFailure.message);
    }
    if (Reflect.get(heightResult, "ok") !== true) {
      return failure("height_range_failed", "Height range lookup must declare ok as true or false");
    }
    let height: { readonly min: number; readonly max: number };
    try {
      height = normalizeHeightRange(Reflect.get(heightResult, "heightRange"));
    } catch (error) {
      return failure("invalid_height_range", errorMessage(error));
    }
    if (entry.bounds.min.y < height.min || entry.bounds.max.y > height.max) {
      return failure(
        "outside_height",
        `Transaction bounds Y ${entry.bounds.min.y}..${entry.bounds.max.y} are outside the dimension height range ${height.min}..${height.max}`,
      );
    }

    let rawChunkStatus: unknown;
    try {
      rawChunkStatus = this.ports.checkChunks(dimensionId, entry.bounds);
    } catch (error) {
      return failure("chunk_check_failed", `Chunk load check failed: ${errorMessage(error)}`);
    }
    const chunkCheck = checkChunkStatus(rawChunkStatus);
    if (!chunkCheck.ok) {
      return failure(chunkCheck.code, chunkCheck.message);
    }

    const snapshotId =
      direction === "undo" ? entry.beforeStructureId : entry.afterStructureId;
    return Object.freeze({
      ok: true,
      direction,
      entry,
      dimensionId,
      snapshotId,
    });
  }

  previewHistory(
    direction: "undo" | "redo",
    request: unknown,
  ): HistoryPreviewResult {
    const prepared = this.prepareHistory(direction, request);
    if (!prepared.ok) {
      return prepared;
    }
    return Object.freeze({
      ok: true,
      direction: prepared.direction,
      entry: prepared.entry,
      restoredSnapshotId: prepared.snapshotId,
    });
  }

  private applyHistory(
    direction: "undo" | "redo",
    request: unknown,
  ): HistoryResult {
    const prepared = this.prepareHistory(direction, request);
    if (!prepared.ok) {
      return prepared;
    }

    const placeFailure = this.tryPlaceStructure(
      prepared.snapshotId,
      prepared.dimensionId,
      prepared.entry.bounds.min,
    );
    if (placeFailure !== undefined) {
      return failure(placeFailure.code, placeFailure.message);
    }

    const committed =
      direction === "undo" ? this.history.commitUndo() : this.history.commitRedo();
    return Object.freeze({
      ok: true,
      direction,
      entry: committed ?? prepared.entry,
      restoredSnapshotId: prepared.snapshotId,
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
    });
  }

  *createHistoryJobGenerator(
    direction: "undo" | "redo",
    request: unknown,
  ): Generator<HistoryJobTick, void, void> {
    yield Object.freeze({ phase: "starting" as const, direction });
    const result = this.applyHistory(direction, request);
    yield Object.freeze({ phase: "finished" as const, direction, result });
  }

  undo(request: unknown): HistoryResult {
    return this.applyHistory("undo", request);
  }

  redo(request: unknown): HistoryResult {
    return this.applyHistory("redo", request);
  }

  clearHistory(): ClearHistoryResult {
    if (this.activeFill !== undefined) {
      return failure(
        "fill_in_progress",
        "Cannot clear history while a fill is active; wait for it to finish or cancel it first",
      );
    }
    const snapshotIds = this.history.clearHistory();
    const cleanup = this.deleteSnapshots(snapshotIds);
    return Object.freeze({
      ok: true,
      snapshotIds: Object.freeze([...snapshotIds]),
      cleanupErrors: cleanup.errors,
    });
  }
}
