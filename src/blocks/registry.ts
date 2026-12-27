/**
 * Runtime block registry. Records are immutable snapshots; colour verification
 * comes only from the injected immutable verified colour source, never from
 * discovery or registration. Ordering is canonical by block identifier.
 */
import { classifyBlock } from "./classification.js";
import {
  checkCapability,
  checkShapeLockCompatibility,
  deriveCapabilities,
  isColorCriticalEligible,
  validateColorCandidateOptions,
  type CapabilityCheckResult,
  type ShapeLockResult,
} from "./compatibility.js";
import { normalizeDiscoveryOutcome } from "./discovery.js";
import { metadataFingerprint, normalizeDiscoveredDescriptor } from "./metadata.js";
import {
  REGISTRY_CACHE_SCHEMA_VERSION,
  normalizeBlockId,
  type BlockCapabilities,
  type BlockCategory,
  type BlockFilter,
  type BlockLookupResult,
  type BlockStateTag,
  type CatalogueEntry,
  type ColorCandidate,
  type ColorCandidateOptions,
  type DiscoveryError,
  type DiscoveryOutcome,
  type RegisteredBlockRecord,
  type RegistryStats,
  type SearchOptions,
  type VerifiedBlockMetadata,
  type VerifiedColorSource,
} from "./types.js";

export type RegistrationResult =
  | {
      readonly ok: true;
      readonly created: boolean;
      readonly duplicate: boolean;
      readonly changed: boolean;
      readonly record: RegisteredBlockRecord;
    }
  | { readonly ok: false; readonly code: string; readonly message: string };

export interface DiscoverySummary {
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly unavailable: number;
  readonly total: number;
  readonly errors: readonly DiscoveryError[];
}

function compareIds(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function unknownCapabilities(): BlockCapabilities {
  return deriveCapabilities(undefined);
}

function makeRecord(params: {
  readonly id: string;
  readonly order: number;
  readonly available: boolean;
  readonly metadata?: VerifiedBlockMetadata;
  readonly colorStatus: "color_verified" | "color_unverified";
}): RegisteredBlockRecord {
  const metadata = params.metadata;
  const metadataVerified = metadata !== undefined;
  const record: RegisteredBlockRecord = Object.freeze({
    id: params.id,
    firstDiscoveredAtOrder: params.order,
    discovered: true,
    registered: true,
    available: params.available,
    metadataVerified,
    ...(metadata !== undefined ? { metadata } : {}),
    colorStatus: params.colorStatus,
    classification: metadata !== undefined ? classifyBlock(metadata) : "unknown",
    capabilities: metadata !== undefined ? deriveCapabilities(metadata) : unknownCapabilities(),
    revalidationNeeded: !(params.available && metadataVerified),
  });
  return record;
}

function recordsEqual(left: RegisteredBlockRecord, right: RegisteredBlockRecord): boolean {
  if (
    left.id !== right.id ||
    left.firstDiscoveredAtOrder !== right.firstDiscoveredAtOrder ||
    left.discovered !== right.discovered ||
    left.registered !== right.registered ||
    left.available !== right.available ||
    left.metadataVerified !== right.metadataVerified ||
    left.colorStatus !== right.colorStatus ||
    left.classification !== right.classification ||
    left.revalidationNeeded !== right.revalidationNeeded
  ) {
    return false;
  }
  if (metadataFingerprint(left.metadata) !== metadataFingerprint(right.metadata)) {
    return false;
  }
  const leftKeys = Object.keys(left.capabilities);
  const rightKeys = Object.keys(right.capabilities);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  for (const key of leftKeys) {
    if (left.capabilities[key] !== right.capabilities[key]) {
      return false;
    }
  }
  return true;
}

function validateLimit(limit: number | undefined): void {
  if (limit === undefined) {
    return;
  }
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0) {
    throw new RangeError("Filter limit must be a non-negative integer");
  }
}

export class BlockRegistry {
  private readonly entries = new Map<string, RegisteredBlockRecord>();
  private readonly colorSource: VerifiedColorSource | undefined;
  private nextOrder = 0;

  constructor(options: { readonly colorSource?: VerifiedColorSource } = {}) {
    this.colorSource = options.colorSource;
  }

  private computeColorStatus(id: string): "color_verified" | "color_unverified" {
    const source = this.colorSource;
    if (source !== undefined && source.get(id) !== undefined) {
      return "color_verified";
    }
    return "color_unverified";
  }

  registerDescriptor(descriptor: unknown): RegistrationResult {
    const normalized = normalizeDiscoveredDescriptor(descriptor);
    if (!normalized.ok) {
      return normalized;
    }
    const incoming = normalized.descriptor;
    const existing = this.entries.get(incoming.id);
    if (existing === undefined) {
      const order = this.nextOrder;
      this.nextOrder += 1;
      const record = makeRecord({
        id: incoming.id,
        order,
        available: true,
        ...(incoming.metadata !== undefined ? { metadata: incoming.metadata } : {}),
        colorStatus: this.computeColorStatus(incoming.id),
      });
      this.entries.set(incoming.id, record);
      return Object.freeze({
        ok: true,
        created: true,
        duplicate: false,
        changed: true,
        record,
      });
    }

    // Verified metadata is preserved when a later descriptor carries none;
    // new verified metadata replaces it and triggers deterministic revalidation.
    const metadata = incoming.metadata !== undefined ? incoming.metadata : existing.metadata;
    const rebuilt = makeRecord({
      id: existing.id,
      order: existing.firstDiscoveredAtOrder,
      available: true,
      ...(metadata !== undefined ? { metadata } : {}),
      colorStatus: this.computeColorStatus(existing.id),
    });
    const changed = !recordsEqual(existing, rebuilt);
    if (changed) {
      this.entries.set(existing.id, rebuilt);
    }
    return Object.freeze({
      ok: true,
      created: false,
      duplicate: true,
      changed,
      record: changed ? rebuilt : existing,
    });
  }

  applyDiscovery(outcome: DiscoveryOutcome | unknown): DiscoverySummary {
    const normalized = normalizeDiscoveryOutcome(outcome);
    const errors: DiscoveryError[] = [...normalized.errors];
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let unavailable = 0;
    const seen = new Set<string>();
    for (const descriptor of normalized.descriptors) {
      seen.add(descriptor.id);
      const registration = this.registerDescriptor(descriptor);
      if (!registration.ok) {
        errors.push(
          Object.freeze({
            blockId: descriptor.id,
            code: registration.code,
            message: registration.message,
            recoverable: true,
          }),
        );
        continue;
      }
      if (registration.created) {
        added += 1;
      } else if (registration.changed) {
        updated += 1;
      } else {
        unchanged += 1;
      }
    }
    if (errors.length === 0) {
      unavailable = this.markMissingUnavailable(seen);
    }
    return Object.freeze({
      added,
      updated,
      unchanged,
      unavailable,
      total: normalized.descriptors.length,
      errors: Object.freeze(errors),
    });
  }

  markCachedId(id: string): boolean {
    const canonical = normalizeBlockId(id);
    if (canonical === undefined || this.entries.has(canonical)) {
      return false;
    }
    const order = this.nextOrder;
    this.nextOrder += 1;
    // Cache hydration is provisional: it never confers colour verification or
    // metadata verification and does not make a block available.
    const record = makeRecord({
      id: canonical,
      order,
      available: false,
      colorStatus: "color_unverified",
    });
    this.entries.set(canonical, record);
    return true;
  }

  listRegisteredIds(): readonly string[] {
    const ids = [...this.entries.keys()].sort(compareIds);
    return Object.freeze(ids);
  }

  markMissingUnavailable(seenIds: ReadonlySet<string>): number {
    let count = 0;
    for (const [id, record] of this.entries) {
      if (seenIds.has(id) || !record.available) {
        continue;
      }
      const updated = makeRecord({
        id,
        order: record.firstDiscoveredAtOrder,
        available: false,
        ...(record.metadata !== undefined ? { metadata: record.metadata } : {}),
        colorStatus: record.colorStatus,
      });
      this.entries.set(id, updated);
      count += 1;
    }
    return count;
  }

  count(): number {
    return this.entries.size;
  }

  private sortedRecords(): readonly RegisteredBlockRecord[] {
    const records = [...this.entries.values()].sort((left, right) => compareIds(left.id, right.id));
    return Object.freeze(records);
  }

  listBlocks(): readonly RegisteredBlockRecord[] {
    return this.sortedRecords();
  }

  getBlock(id: string): BlockLookupResult {
    const canonical = normalizeBlockId(id);
    if (canonical === undefined) {
      return Object.freeze({
        ok: false,
        code: "invalid_id",
        message: `Invalid block identifier: ${String(id)}`,
      });
    }
    const record = this.entries.get(canonical);
    if (record === undefined) {
      return Object.freeze({
        ok: false,
        code: "unknown_id",
        message: `Block ${canonical} is not registered`,
      });
    }
    if (!record.available) {
      return Object.freeze({
        ok: false,
        code: "unavailable",
        message: `Block ${canonical} is unavailable`,
      });
    }
    return Object.freeze({ ok: true, block: record });
  }

  getBlockRecord(id: string): RegisteredBlockRecord | undefined {
    const canonical = normalizeBlockId(id);
    if (canonical === undefined) {
      return undefined;
    }
    return this.entries.get(canonical);
  }

  filterBlocks(filter: BlockFilter = {}): readonly RegisteredBlockRecord[] {
    const limit = filter.limit;
    validateLimit(limit);
    if (limit === 0) {
      return Object.freeze([]);
    }
    const includeUnavailable = filter.includeUnavailable === true;
    const search =
      typeof filter.search === "string" ? filter.search.trim().toLowerCase() : undefined;
    const results: RegisteredBlockRecord[] = [];
    for (const record of this.sortedRecords()) {
      if (filter.available === true && !record.available) {
        continue;
      }
      if (filter.available === false && record.available) {
        continue;
      }
      if (filter.available === undefined && !includeUnavailable && !record.available) {
        continue;
      }
      if (filter.category !== undefined && record.classification !== filter.category) {
        continue;
      }
      if (filter.colorStatus !== undefined && record.colorStatus !== filter.colorStatus) {
        continue;
      }
      if (
        filter.metadataVerified !== undefined &&
        record.metadataVerified !== filter.metadataVerified
      ) {
        continue;
      }
      if (filter.capability !== undefined) {
        const expected = filter.capabilityStatus ?? "verified";
        if (record.capabilities[filter.capability] !== expected) {
          continue;
        }
      }
      if (search !== undefined && search.length > 0 && !record.id.includes(search)) {
        continue;
      }
      results.push(record);
      if (limit !== undefined && results.length >= limit) {
        break;
      }
    }
    return Object.freeze(results);
  }

  searchBlocks(query: string, options: SearchOptions = {}): readonly RegisteredBlockRecord[] {
    const filter: {
      search: string;
      limit?: number;
      includeUnavailable?: boolean;
    } = { search: query };
    if (options.limit !== undefined) {
      filter.limit = options.limit;
    }
    if (options.includeUnavailable !== undefined) {
      filter.includeUnavailable = options.includeUnavailable;
    }
    return this.filterBlocks(filter);
  }

  listByCategory(category: BlockCategory): readonly RegisteredBlockRecord[] {
    return this.filterBlocks({ category });
  }

  getStateTags(id: string, capability?: string): readonly BlockStateTag[] {
    const canonical = normalizeBlockId(id);
    if (canonical === undefined) {
      return Object.freeze([]);
    }
    const record = this.entries.get(canonical);
    if (record === undefined) {
      return Object.freeze([]);
    }
    const tags: BlockStateTag[] = ["discovered"];
    if (record.registered) {
      tags.push("registered");
    }
    if (record.metadataVerified) {
      tags.push("metadata_verified");
    }
    tags.push(record.colorStatus);
    if (!record.available) {
      tags.push("unavailable");
    }
    if (capability !== undefined) {
      const status = record.capabilities[capability];
      if (status === "unsupported") {
        tags.push("unsupported");
      }
    }
    return Object.freeze(tags);
  }

  getCatalogue(options: BlockFilter = {}): readonly CatalogueEntry[] {
    const records = this.filterBlocks(options);
    const entries: CatalogueEntry[] = [];
    for (const record of records) {
      entries.push(
        Object.freeze({
          id: record.id,
          colorStatus: record.colorStatus,
          colorIndicator: record.colorStatus === "color_verified" ? "verified" : "unverified",
          metadataVerified: record.metadataVerified,
          metadataIndicator: record.metadataVerified ? "verified" : "unknown",
          category: record.classification,
          available: record.available,
        }),
      );
    }
    return Object.freeze(entries);
  }

  getStats(): RegistryStats {
    let available = 0;
    let metadataVerified = 0;
    let colorVerified = 0;
    let colorUnverified = 0;
    for (const record of this.entries.values()) {
      if (record.available) {
        available += 1;
      }
      if (record.metadataVerified) {
        metadataVerified += 1;
      }
      if (record.colorStatus === "color_verified") {
        colorVerified += 1;
      } else {
        colorUnverified += 1;
      }
    }
    return Object.freeze({
      total: this.entries.size,
      available,
      unavailable: this.entries.size - available,
      metadataVerified,
      colorVerified,
      colorUnverified,
    });
  }

  getColorCandidates(options: ColorCandidateOptions = {}): readonly ColorCandidate[] {
    validateColorCandidateOptions(options);
    const source = this.colorSource;
    if (source === undefined) {
      return Object.freeze([]);
    }
    const candidates: ColorCandidate[] = [];
    for (const record of this.sortedRecords()) {
      const eligibility = isColorCriticalEligible(record, source, options);
      if (eligibility.ok) {
        candidates.push(
          Object.freeze({
            id: eligibility.id,
            record: eligibility.record,
            color: eligibility.color,
          }),
        );
      }
    }
    return Object.freeze(candidates);
  }

  checkCapability(id: string, capability: string): CapabilityCheckResult {
    const lookup = this.getBlock(id);
    if (!lookup.ok) {
      return Object.freeze({ ok: false, code: lookup.code, message: lookup.message });
    }
    return checkCapability(lookup.block, capability);
  }

  checkShapeLock(fromId: string, toId: string): ShapeLockResult {
    const from = this.getBlock(fromId);
    if (!from.ok) {
      return Object.freeze({ ok: false, code: from.code, message: from.message });
    }
    const to = this.getBlock(toId);
    if (!to.ok) {
      return Object.freeze({ ok: false, code: to.code, message: to.message });
    }
    return checkShapeLockCompatibility(from.block, to.block);
  }
}

export function serializeRegistryCache(registry: BlockRegistry): string {
  return JSON.stringify({
    schemaVersion: REGISTRY_CACHE_SCHEMA_VERSION,
    ids: registry.listRegisteredIds(),
  });
}
