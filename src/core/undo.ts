/**
 * Pure bounded transaction history state machine for undo/redo.
 *
 * The history stores immutable entries and never touches world state. Pointers
 * move only through commitUndo/commitRedo so a failed restore can peek the
 * target snapshot and leave the pointer untouched for a retry. Recording a new
 * entry truncates the redo branch and evicts the oldest entries, returning all
 * snapshot identifiers that callers must delete from memory structure storage.
 */
import { normalizeBlockBounds, type BlockBounds } from "../geometry/bounds.js";

export const DEFAULT_MAX_HISTORY_ENTRIES = 32;

export interface SnapshotIdentifiers {
  readonly sequence: number;
  readonly transactionId: string;
  readonly beforeStructureId: string;
  readonly afterStructureId: string;
}

export interface TransactionEntry {
  readonly id: string;
  readonly label: string;
  readonly dimensionId: string;
  readonly bounds: BlockBounds;
  readonly beforeStructureId: string;
  readonly afterStructureId: string;
  readonly partial: boolean;
}

export interface TransactionEntryInput {
  readonly id: string;
  readonly label: string;
  readonly dimensionId: string;
  readonly bounds: unknown;
  readonly beforeStructureId: string;
  readonly afterStructureId: string;
  readonly partial?: boolean;
}

export interface RecordResult {
  readonly entry: TransactionEntry;
  readonly removedEntries: readonly TransactionEntry[];
  readonly snapshotIdsToDelete: readonly string[];
}

export interface HistoryState {
  readonly cursor: number;
  readonly size: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly entries: readonly TransactionEntry[];
}

export interface TransactionHistoryOptions {
  readonly maxEntries?: number;
}

function isObjectRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Generates deterministic canonical memory-structure identifiers for a
 * positive transaction sequence number. No random values are used.
 */
export function snapshotIdentifiers(sequence: number): SnapshotIdentifiers {
  if (typeof sequence !== "number" || !Number.isInteger(sequence) || sequence < 1) {
    throw new RangeError(
      `Snapshot sequence must be a positive integer >= 1; received ${String(sequence)}`,
    );
  }
  return Object.freeze({
    sequence,
    transactionId: `prismsculpt:ps_tx_${sequence}`,
    beforeStructureId: `prismsculpt:ps_tx_${sequence}_before`,
    afterStructureId: `prismsculpt:ps_tx_${sequence}_after`,
  });
}

function validateEntry(input: unknown): TransactionEntry {
  if (!isObjectRecord(input)) {
    throw new TypeError("Transaction entry must be an object");
  }
  const rawId: unknown = Reflect.get(input, "id");
  if (typeof rawId !== "string" || rawId.trim().length === 0) {
    throw new Error("Transaction entry id must be a non-empty string");
  }
  const rawLabel: unknown = Reflect.get(input, "label");
  if (typeof rawLabel !== "string" || rawLabel.trim().length === 0) {
    throw new Error("Transaction entry label must be a non-empty string");
  }
  const rawDimensionId: unknown = Reflect.get(input, "dimensionId");
  if (typeof rawDimensionId !== "string" || rawDimensionId.trim().length === 0) {
    throw new Error("Transaction entry dimensionId must be a non-empty string");
  }
  const rawBefore: unknown = Reflect.get(input, "beforeStructureId");
  if (typeof rawBefore !== "string" || rawBefore.trim().length === 0) {
    throw new Error("Transaction entry beforeStructureId must be a non-empty string");
  }
  const rawAfter: unknown = Reflect.get(input, "afterStructureId");
  if (typeof rawAfter !== "string" || rawAfter.trim().length === 0) {
    throw new Error("Transaction entry afterStructureId must be a non-empty string");
  }
  if (rawBefore === rawAfter) {
    throw new Error("Transaction entry before and after structure identifiers must differ");
  }
  const rawPartial: unknown = Reflect.get(input, "partial");
  if (rawPartial !== undefined && typeof rawPartial !== "boolean") {
    throw new TypeError("Transaction entry partial flag must be a boolean when supplied");
  }
  const bounds = normalizeBlockBounds(Reflect.get(input, "bounds"));
  return Object.freeze({
    id: rawId,
    label: rawLabel,
    dimensionId: rawDimensionId,
    bounds,
    beforeStructureId: rawBefore,
    afterStructureId: rawAfter,
    partial: rawPartial === true,
  });
}

function entrySnapshotIds(entries: readonly TransactionEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of entries) {
    ids.push(entry.beforeStructureId, entry.afterStructureId);
  }
  return ids;
}

export class TransactionHistory {
  private readonly maxEntries: number;
  private entries: TransactionEntry[] = [];
  private cursor = 0;
  private nextSequence = 1;

  constructor(options: TransactionHistoryOptions = {}) {
    if (!isObjectRecord(options)) {
      throw new TypeError("TransactionHistory options must be an object");
    }
    const rawMax: unknown = Reflect.get(options, "maxEntries");
    if (rawMax === undefined) {
      this.maxEntries = DEFAULT_MAX_HISTORY_ENTRIES;
      return;
    }
    if (typeof rawMax !== "number") {
      throw new TypeError("maxEntries must be a number");
    }
    if (!Number.isInteger(rawMax) || rawMax < 1) {
      throw new RangeError(
        `maxEntries must be a positive integer >= 1; received ${String(rawMax)}`,
      );
    }
    this.maxEntries = rawMax;
  }

  /**
   * Reserves the next deterministic identifier set. The sequence advances
   * monotonically and is independent of history clearing.
   */
  reserveIdentifiers(): SnapshotIdentifiers {
    const identifiers = snapshotIdentifiers(this.nextSequence);
    this.nextSequence += 1;
    return identifiers;
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor < this.entries.length;
  }

  peekUndo(): TransactionEntry | undefined {
    if (this.cursor <= 0) {
      return undefined;
    }
    return this.entries[this.cursor - 1];
  }

  commitUndo(): TransactionEntry | undefined {
    const entry = this.peekUndo();
    if (entry === undefined) {
      return undefined;
    }
    this.cursor -= 1;
    return entry;
  }

  peekRedo(): TransactionEntry | undefined {
    if (this.cursor >= this.entries.length) {
      return undefined;
    }
    return this.entries[this.cursor];
  }

  commitRedo(): TransactionEntry | undefined {
    const entry = this.peekRedo();
    if (entry === undefined) {
      return undefined;
    }
    this.cursor += 1;
    return entry;
  }

  record(input: unknown): RecordResult {
    const entry = validateEntry(input);
    for (const existing of this.entries) {
      if (existing.id === entry.id) {
        throw new Error(`Transaction entry id "${entry.id}" already exists (duplicate id)`);
      }
    }

    const removed: TransactionEntry[] = [];
    if (this.cursor < this.entries.length) {
      const redoBranch = this.entries.slice(this.cursor);
      removed.push(...redoBranch);
      this.entries.length = this.cursor;
    }
    this.entries.push(entry);
    this.cursor = this.entries.length;

    while (this.entries.length > this.maxEntries) {
      const evicted = this.entries.shift();
      if (evicted !== undefined) {
        removed.push(evicted);
      }
      this.cursor -= 1;
    }

    const snapshotIdsToDelete = Object.freeze(entrySnapshotIds(removed));
    return Object.freeze({
      entry,
      removedEntries: Object.freeze(removed),
      snapshotIdsToDelete,
    });
  }

  getEntries(): readonly TransactionEntry[] {
    return Object.freeze([...this.entries]);
  }

  getState(): HistoryState {
    return Object.freeze({
      cursor: this.cursor,
      size: this.entries.length,
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      entries: this.getEntries(),
    });
  }

  clearHistory(): readonly string[] {
    const ids = entrySnapshotIds(this.entries);
    this.entries = [];
    this.cursor = 0;
    return Object.freeze(ids);
  }
}
