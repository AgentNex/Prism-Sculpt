/**
 * Discovery normalization, diffing, bounded incremental sessions, and
 * non-authoritative cache parsing. Pure modules only; provider calls are
 * injected and instrumented so bounded steps never re-enumerate implicitly.
 */
import { sanitizeVerifiedMetadata } from "./metadata.js";
import {
  REGISTRY_CACHE_SCHEMA_VERSION,
  isPlainRecord,
  normalizeBlockId,
  type DiscoveredBlockDescriptor,
  type DiscoveryError,
  type DiscoveryOutcome,
  type VerifiedBlockMetadata,
} from "./types.js";
import type { BlockRegistry } from "./registry.js";

export { REGISTRY_CACHE_SCHEMA_VERSION };

export interface DiscoveryProvider {
  enumerate(): unknown;
}

export interface IncrementalDiscoveryOptions {
  readonly provider: DiscoveryProvider;
  readonly registry: BlockRegistry;
  readonly batchSize?: number;
}

export interface DiscoveryStepResult {
  readonly stepProcessed: number;
  readonly done: boolean;
  readonly total: number;
  readonly processed: number;
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly unavailable: number;
  readonly errors: readonly DiscoveryError[];
}

export interface DiscoveryStatus {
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
}

export type RegistryCacheParseResult =
  | { readonly ok: true; readonly ids: readonly string[] }
  | { readonly ok: false; readonly code: string; readonly message: string };

function makeError(
  code: string,
  message: string,
  recoverable: boolean,
  blockId?: string,
): DiscoveryError {
  return Object.freeze({
    code,
    message,
    recoverable,
    ...(blockId !== undefined ? { blockId } : {}),
  });
}

function normalizeErrorEntry(entry: unknown): DiscoveryError | undefined {
  if (!isPlainRecord(entry)) {
    return undefined;
  }
  const code = entry.code;
  const message = entry.message;
  const recoverable = entry.recoverable;
  const blockId = entry.blockId;
  if (
    typeof code !== "string" ||
    code.length === 0 ||
    typeof message !== "string" ||
    typeof recoverable !== "boolean"
  ) {
    return undefined;
  }
  if (blockId !== undefined && typeof blockId !== "string") {
    return undefined;
  }
  return makeError(code, message, recoverable, blockId);
}

/**
 * Tolerant normalization of adapter discovery output. Malformed descriptors,
 * duplicate ids, and invalid metadata are reported as errors rather than
 * throwing; valid metadata is sanitized and frozen. Output order is canonical.
 */
export function normalizeDiscoveryOutcome(outcome: unknown): DiscoveryOutcome {
  const errors: DiscoveryError[] = [];
  const descriptors: DiscoveredBlockDescriptor[] = [];
  if (!isPlainRecord(outcome) || !Array.isArray(outcome.descriptors)) {
    errors.push(
      makeError(
        "malformed_outcome",
        "Discovery outcome must be an object with a descriptors array",
        false,
      ),
    );
    return Object.freeze({
      descriptors: Object.freeze(descriptors),
      errors: Object.freeze(errors),
    });
  }

  const rawErrors = outcome.errors;
  if (Array.isArray(rawErrors)) {
    for (const entry of rawErrors) {
      const normalized = normalizeErrorEntry(entry);
      if (normalized === undefined) {
        errors.push(
          makeError(
            "malformed_error",
            "Discovery error entry was malformed and was discarded",
            true,
          ),
        );
      } else {
        errors.push(normalized);
      }
    }
  } else if (rawErrors !== undefined) {
    errors.push(makeError("malformed_error", "Discovery errors must be an array", true));
  }

  const seen = new Set<string>();
  for (const entry of outcome.descriptors) {
    if (!isPlainRecord(entry)) {
      errors.push(
        makeError("invalid_descriptor", "Discovery descriptor was not an object", true),
      );
      continue;
    }
    const rawId = entry.id;
    const canonical = normalizeBlockId(rawId);
    if (canonical === undefined) {
      const label = typeof rawId === "string" && rawId.length > 0 ? rawId : "<non-string>";
      errors.push(
        makeError("invalid_block_id", `Invalid block identifier: ${label}`, true, undefined),
      );
      continue;
    }
    if (entry.source !== "stable-api") {
      errors.push(
        makeError(
          "invalid_descriptor",
          `Block descriptor ${canonical} must declare source "stable-api"`,
          true,
          canonical,
        ),
      );
      continue;
    }
    if (seen.has(canonical)) {
      errors.push(
        makeError(
          "duplicate_descriptor",
          `Duplicate block descriptor ${canonical} was ignored`,
          true,
          canonical,
        ),
      );
      continue;
    }
    seen.add(canonical);
    let metadata: VerifiedBlockMetadata | undefined;
    if (Object.prototype.hasOwnProperty.call(entry, "metadata") && entry.metadata !== undefined) {
      const metadataResult = sanitizeVerifiedMetadata(entry.metadata);
      if (metadataResult.ok) {
        metadata = metadataResult.metadata;
      } else {
        errors.push(
          makeError(
            "invalid_metadata",
            `Metadata for ${canonical} was discarded: ${metadataResult.message}`,
            true,
            canonical,
          ),
        );
      }
    }
    const descriptor: DiscoveredBlockDescriptor =
      metadata !== undefined
        ? Object.freeze({ id: canonical, source: "stable-api" as const, metadata })
        : Object.freeze({ id: canonical, source: "stable-api" as const });
    descriptors.push(descriptor);
  }

  descriptors.sort((left, right) => {
    if (left.id < right.id) {
      return -1;
    }
    if (left.id > right.id) {
      return 1;
    }
    return 0;
  });
  return Object.freeze({
    descriptors: Object.freeze(descriptors),
    errors: Object.freeze(errors),
  });
}

export interface DiscoveryDiff {
  readonly added: readonly string[];
  readonly unchanged: readonly string[];
  readonly missing: readonly string[];
  readonly errors: readonly DiscoveryError[];
}

export function diffDiscovery(
  previousIds: readonly string[],
  outcome: DiscoveryOutcome,
): DiscoveryDiff {
  const normalized = normalizeDiscoveryOutcome(outcome);
  const previous = new Set<string>();
  for (const rawId of previousIds) {
    const canonical = normalizeBlockId(rawId);
    if (canonical !== undefined) {
      previous.add(canonical);
    }
  }
  const current = new Set<string>();
  for (const descriptor of normalized.descriptors) {
    current.add(descriptor.id);
  }
  const added: string[] = [];
  const unchanged: string[] = [];
  const missing: string[] = [];
  for (const id of current) {
    if (previous.has(id)) {
      unchanged.push(id);
    } else {
      added.push(id);
    }
  }
  for (const id of previous) {
    if (!current.has(id)) {
      missing.push(id);
    }
  }
  added.sort();
  unchanged.sort();
  missing.sort();
  return Object.freeze({
    added: Object.freeze(added),
    unchanged: Object.freeze(unchanged),
    missing: Object.freeze(missing),
    errors: normalized.errors,
  });
}

interface DiscoverySession {
  readonly queue: readonly DiscoveredBlockDescriptor[];
  readonly seenIds: ReadonlySet<string>;
  readonly errors: DiscoveryError[];
  authoritative: boolean;
  cursor: number;
  processed: number;
  added: number;
  updated: number;
  unchanged: number;
  unavailable: number;
  finalized: boolean;
  done: boolean;
}

function isDiscoveryProvider(value: unknown): value is DiscoveryProvider {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "enumerate") === "function"
  );
}

function isRegistryBinding(value: unknown): value is BlockRegistry {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "registerDescriptor") === "function" &&
    typeof Reflect.get(value, "markMissingUnavailable") === "function"
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "unknown error";
}

export class IncrementalDiscovery {
  private readonly provider: DiscoveryProvider;
  private readonly registry: BlockRegistry;
  private readonly batchSize: number;
  private session: DiscoverySession | undefined;
  private providerCalls = 0;

  constructor(options: IncrementalDiscoveryOptions) {
    const raw = isPlainRecord(options) ? options : undefined;
    const provider = raw?.provider;
    if (!isDiscoveryProvider(provider)) {
      throw new TypeError("IncrementalDiscovery requires a provider exposing enumerate()");
    }
    const registry = raw?.registry;
    if (!isRegistryBinding(registry)) {
      throw new TypeError("IncrementalDiscovery requires a block registry");
    }
    const rawBatchSize = raw?.batchSize ?? 64;
    if (
      typeof rawBatchSize !== "number" ||
      !Number.isInteger(rawBatchSize) ||
      rawBatchSize < 1
    ) {
      throw new RangeError("IncrementalDiscovery batchSize must be a positive integer");
    }
    this.provider = provider;
    this.registry = registry;
    this.batchSize = rawBatchSize;
  }

  getProviderCallCount(): number {
    return this.providerCalls;
  }

  start(): boolean {
    return this.beginSession();
  }

  refresh(): boolean {
    return this.beginSession();
  }

  private beginSession(): boolean {
    if (this.session !== undefined && !this.session.done) {
      return false;
    }
    this.providerCalls += 1;
    const errors: DiscoveryError[] = [];
    let descriptors: readonly DiscoveredBlockDescriptor[] = [];
    try {
      const normalized = normalizeDiscoveryOutcome(this.provider.enumerate());
      descriptors = normalized.descriptors;
      for (const error of normalized.errors) {
        errors.push(error);
      }
    } catch (error) {
      errors.push(
        makeError(
          "enumeration_failed",
          `Discovery enumeration failed: ${errorMessage(error)}`,
          true,
        ),
      );
    }
    const seenIds = new Set<string>();
    for (const descriptor of descriptors) {
      seenIds.add(descriptor.id);
    }
    this.session = {
      queue: descriptors,
      seenIds,
      errors,
      authoritative: errors.length === 0,
      cursor: 0,
      processed: 0,
      added: 0,
      updated: 0,
      unchanged: 0,
      unavailable: 0,
      finalized: false,
      done: false,
    };
    return true;
  }

  step(): DiscoveryStepResult {
    const session = this.session;
    if (session === undefined) {
      return this.buildSummary(0, true, undefined);
    }
    if (session.done) {
      return this.buildSummary(0, true, session);
    }
    let stepProcessed = 0;
    while (stepProcessed < this.batchSize && session.cursor < session.queue.length) {
      const descriptor = session.queue[session.cursor];
      session.cursor += 1;
      if (descriptor === undefined) {
        continue;
      }
      const registration = this.registry.registerDescriptor(descriptor);
      if (registration.ok) {
        if (registration.created) {
          session.added += 1;
        } else if (registration.changed) {
          session.updated += 1;
        } else {
          session.unchanged += 1;
        }
      } else {
        session.errors.push(
          makeError(registration.code, registration.message, true, descriptor.id),
        );
        session.authoritative = false;
      }
      session.processed += 1;
      stepProcessed += 1;
    }
    if (session.cursor >= session.queue.length) {
      if (!session.finalized) {
        session.finalized = true;
        if (session.authoritative) {
          session.unavailable = this.registry.markMissingUnavailable(session.seenIds);
        }
      }
      session.done = true;
    }
    return this.buildSummary(stepProcessed, session.done, session);
  }

  runToCompletion(): DiscoveryStepResult {
    let result = this.step();
    let guard = 0;
    while (!result.done) {
      result = this.step();
      guard += 1;
      if (guard > 1_000_000) {
        throw new Error("Incremental discovery did not complete within its safety bound");
      }
    }
    return result;
  }

  getStatus(): DiscoveryStatus {
    const session = this.session;
    return Object.freeze({
      active: session !== undefined && !session.done,
      done: session !== undefined && session.done,
      total: session?.queue.length ?? 0,
      processed: session?.processed ?? 0,
      added: session?.added ?? 0,
      updated: session?.updated ?? 0,
      unchanged: session?.unchanged ?? 0,
      unavailable: session?.unavailable ?? 0,
      errors: Object.freeze([...(session?.errors ?? [])]),
      providerCalls: this.providerCalls,
    });
  }

  private buildSummary(
    stepProcessed: number,
    done: boolean,
    session: DiscoverySession | undefined,
  ): DiscoveryStepResult {
    return Object.freeze({
      stepProcessed,
      done,
      total: session?.queue.length ?? 0,
      processed: session?.processed ?? 0,
      added: session?.added ?? 0,
      updated: session?.updated ?? 0,
      unchanged: session?.unchanged ?? 0,
      unavailable: session?.unavailable ?? 0,
      errors: Object.freeze([...(session?.errors ?? [])]),
    });
  }
}

function failCacheParse(code: string, message: string): RegistryCacheParseResult {
  return Object.freeze({ ok: false, code, message });
}

/**
 * Parses cached ids. The cache is never authoritative: parsing validates the
 * schema version and canonical ids, and hydration only creates provisional
 * unavailable records that must be reconciled by fresh enumeration.
 */
export function parseRegistryCache(raw: unknown): RegistryCacheParseResult {
  if (typeof raw !== "string") {
    return failCacheParse("invalid_json", "Registry cache must be a JSON string");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return failCacheParse("invalid_json", "Registry cache is not valid JSON");
  }
  if (!isPlainRecord(parsed)) {
    return failCacheParse("invalid_version", "Registry cache root must be an object");
  }
  if (parsed.schemaVersion !== REGISTRY_CACHE_SCHEMA_VERSION) {
    return failCacheParse(
      "invalid_version",
      `Registry cache schemaVersion must be ${REGISTRY_CACHE_SCHEMA_VERSION}`,
    );
  }
  const rawIds = parsed.ids;
  if (!Array.isArray(rawIds)) {
    return failCacheParse("malformed_cache", "Registry cache ids must be an array");
  }
  const ids = new Set<string>();
  for (const rawId of rawIds) {
    const canonical = normalizeBlockId(rawId);
    if (canonical === undefined) {
      return failCacheParse("malformed_entry", "Registry cache contains a malformed block id");
    }
    ids.add(canonical);
  }
  const sorted = [...ids].sort();
  return Object.freeze({ ok: true, ids: Object.freeze(sorted) });
}
