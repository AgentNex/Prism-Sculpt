/**
 * Shared block-library facade combining the runtime registry, bounded
 * incremental discovery, catalogue/search/filter views, capability and Shape
 * Lock checks, colour-candidate gating, and non-authoritative cache hydration.
 */
import type {
  BlockFilter,
  BlockLookupResult,
  BlockStateTag,
  CatalogueEntry,
  ColorCandidate,
  ColorCandidateOptions,
  DiscoveryError,
  RegisteredBlockRecord,
  RegistryStats,
  SearchOptions,
  VerifiedColorSource,
} from "./types.js";
import { BlockRegistry, serializeRegistryCache, type RegistrationResult } from "./registry.js";
import {
  IncrementalDiscovery,
  parseRegistryCache,
  type DiscoveryProvider,
  type DiscoveryStepResult,
  type RegistryCacheParseResult,
} from "./discovery.js";
import type { CapabilityCheckResult, ShapeLockResult } from "./compatibility.js";

export interface BlockLibraryOptions {
  readonly provider?: DiscoveryProvider;
  readonly colorSource?: VerifiedColorSource;
  readonly batchSize?: number;
}

export interface LibraryDiscoveryStatus {
  readonly active: boolean;
  readonly done: boolean;
  readonly total: number;
  readonly processed: number;
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly unavailable: number;
  readonly errors: readonly DiscoveryError[];
  readonly providerCalls: number;
  readonly registryTotal: number;
  readonly registryAvailable: number;
  readonly colorVerified: number;
  readonly colorUnverified: number;
}

const NO_PROVIDER: DiscoveryProvider = Object.freeze({
  enumerate(): unknown {
    return {
      descriptors: [],
      errors: [
        {
          code: "provider_unavailable",
          message: "No discovery provider is configured",
          recoverable: true,
        },
      ],
    };
  },
});

export class BlockLibrary {
  readonly registry: BlockRegistry;
  readonly discovery: IncrementalDiscovery;

  constructor(options: BlockLibraryOptions = {}) {
    const rawOptions = typeof options === "object" && options !== null ? options : {};
    const colorSource = rawOptions.colorSource;
    this.registry = new BlockRegistry(colorSource !== undefined ? { colorSource } : {});
    const provider = rawOptions.provider ?? NO_PROVIDER;
    const batchSize = rawOptions.batchSize;
    this.discovery = new IncrementalDiscovery({
      provider,
      registry: this.registry,
      ...(batchSize !== undefined ? { batchSize } : {}),
    });
  }

  startDiscovery(): boolean {
    return this.discovery.start();
  }

  stepDiscovery(): DiscoveryStepResult {
    return this.discovery.step();
  }

  runDiscoveryToCompletion(): DiscoveryStepResult {
    return this.discovery.runToCompletion();
  }

  getDiscoveryStatus(): LibraryDiscoveryStatus {
    const status = this.discovery.getStatus();
    const stats = this.registry.getStats();
    return Object.freeze({
      active: status.active,
      done: status.done,
      total: status.total,
      processed: status.processed,
      added: status.added,
      updated: status.updated,
      unchanged: status.unchanged,
      unavailable: status.unavailable,
      errors: status.errors,
      providerCalls: status.providerCalls,
      registryTotal: stats.total,
      registryAvailable: stats.available,
      colorVerified: stats.colorVerified,
      colorUnverified: stats.colorUnverified,
    });
  }

  getBlock(id: string): BlockLookupResult {
    return this.registry.getBlock(id);
  }

  getBlockRecord(id: string): RegisteredBlockRecord | undefined {
    return this.registry.getBlockRecord(id);
  }

  searchBlocks(query: string, options: SearchOptions = {}): readonly RegisteredBlockRecord[] {
    return this.registry.searchBlocks(query, options);
  }

  filterBlocks(filter: BlockFilter = {}): readonly RegisteredBlockRecord[] {
    return this.registry.filterBlocks(filter);
  }

  getCatalogue(options: BlockFilter = {}): readonly CatalogueEntry[] {
    return this.registry.getCatalogue(options);
  }

  getStateTags(id: string, capability?: string): readonly BlockStateTag[] {
    return this.registry.getStateTags(id, capability);
  }

  getStats(): RegistryStats {
    return this.registry.getStats();
  }

  checkCapability(id: string, capability: string): CapabilityCheckResult {
    return this.registry.checkCapability(id, capability);
  }

  checkShapeLock(fromId: string, toId: string): ShapeLockResult {
    return this.registry.checkShapeLock(fromId, toId);
  }

  getColorCandidates(options: ColorCandidateOptions = {}): readonly ColorCandidate[] {
    return this.registry.getColorCandidates(options);
  }

  serializeRegistryCache(): string {
    return serializeRegistryCache(this.registry);
  }

  parseRegistryCache(raw: unknown): RegistryCacheParseResult {
    return parseRegistryCache(raw);
  }

  hydrateCache(raw: unknown): RegistryCacheParseResult {
    const parsed = parseRegistryCache(raw);
    if (!parsed.ok) {
      return parsed;
    }
    for (const id of parsed.ids) {
      this.registry.markCachedId(id);
    }
    return Object.freeze({ ok: true, ids: parsed.ids });
  }

  registerDescriptor(descriptor: unknown): RegistrationResult {
    return this.registry.registerDescriptor(descriptor);
  }
}
