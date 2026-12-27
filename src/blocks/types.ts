/**
 * Pure data contracts for the runtime block registry foundation.
 * No Minecraft imports are permitted in this module or its siblings.
 */

export const REGISTRY_CACHE_SCHEMA_VERSION = "1" as const;

export const BLOCK_CATEGORIES = Object.freeze([
  "full_solid",
  "partial",
  "stairs_slabs",
  "walls_fences",
  "decorative",
  "transparent",
  "plants_vegetation",
  "gravity_affected",
  "interactive",
  "liquid_related",
  "unknown",
] as const);

export type BlockCategory = (typeof BLOCK_CATEGORIES)[number];

export const BLOCK_STATE_TAGS = Object.freeze([
  "discovered",
  "registered",
  "metadata_verified",
  "color_verified",
  "color_unverified",
  "unsupported",
  "unavailable",
] as const);

export type BlockStateTag = (typeof BLOCK_STATE_TAGS)[number];

export type CapabilityStatus = "verified" | "unsupported" | "unknown";

export type CapabilityName =
  | "full_cube"
  | "safe_replace"
  | "shape_lock"
  | "gravity_affected"
  | "interactive"
  | "liquid_related";

export type BlockCapabilities = Readonly<Record<string, CapabilityStatus>>;

export type VerifiedMetadataSource = "stable_api_probe" | "trusted_bundled_metadata";

export type BlockSolidity = "full_cube" | "partial" | "non_solid";

export interface VerifiedBlockMetadata {
  readonly category?: BlockCategory;
  readonly familyKey?: string;
  readonly stateKeys?: readonly string[];
  readonly solidity?: BlockSolidity;
  readonly safeToReplace?: boolean;
  readonly gravityAffected?: boolean;
  readonly interactive?: boolean;
  readonly liquidRelated?: boolean;
  readonly source: VerifiedMetadataSource;
  readonly verifiedAtApiVersion?: string;
}

export interface DiscoveredBlockDescriptor {
  readonly id: string;
  readonly source: "stable-api";
  readonly metadata?: VerifiedBlockMetadata;
}

export interface DiscoveryError {
  readonly blockId?: string;
  readonly code: string;
  readonly message: string;
  readonly recoverable: boolean;
}

export interface DiscoveryOutcome {
  readonly descriptors: readonly DiscoveredBlockDescriptor[];
  readonly errors: readonly DiscoveryError[];
}

export interface RegisteredBlockRecord {
  readonly id: string;
  readonly firstDiscoveredAtOrder: number;
  readonly discovered: boolean;
  readonly registered: boolean;
  readonly available: boolean;
  readonly metadataVerified: boolean;
  readonly metadata?: VerifiedBlockMetadata;
  readonly colorStatus: "color_verified" | "color_unverified";
  readonly classification: BlockCategory;
  readonly capabilities: BlockCapabilities;
  readonly revalidationNeeded: boolean;
}

export type BlockLookupErrorCode = "invalid_id" | "unknown_id" | "unavailable";

export type BlockLookupResult =
  | { readonly ok: true; readonly block: RegisteredBlockRecord }
  | {
      readonly ok: false;
      readonly code: BlockLookupErrorCode;
      readonly message: string;
    };

export interface BlockFilter {
  readonly includeUnavailable?: boolean;
  readonly available?: boolean;
  readonly category?: BlockCategory;
  readonly colorStatus?: "color_verified" | "color_unverified";
  readonly metadataVerified?: boolean;
  readonly capability?: string;
  readonly capabilityStatus?: CapabilityStatus;
  readonly search?: string;
  readonly limit?: number;
}

export interface SearchOptions {
  readonly limit?: number;
  readonly includeUnavailable?: boolean;
}

export interface CatalogueEntry {
  readonly id: string;
  readonly colorStatus: "color_verified" | "color_unverified";
  readonly colorIndicator: "verified" | "unverified";
  readonly metadataVerified: boolean;
  readonly metadataIndicator: "verified" | "unknown";
  readonly category: BlockCategory;
  readonly available: boolean;
}

export interface RegistryStats {
  readonly total: number;
  readonly available: number;
  readonly unavailable: number;
  readonly metadataVerified: number;
  readonly colorVerified: number;
  readonly colorUnverified: number;
}

export interface ColorCandidateOptions {
  readonly requiredFlags?: number;
  readonly requiredCapabilities?: readonly string[];
}

export interface ColorCandidate {
  readonly id: string;
  readonly record: RegisteredBlockRecord;
  readonly color: VerifiedColorRecord;
}

export interface VerifiedColorProvenance {
  readonly source: string;
  readonly version?: string;
  readonly license?: string;
  readonly measurementMethod?: string;
}

export interface VerifiedColorRecord {
  readonly id: string;
  readonly srgb: readonly [number, number, number];
  readonly hsv: Readonly<{ h: number; s: number; v: number }>;
  readonly oklab: readonly [number, number, number];
  readonly variance: number;
  readonly flags: number;
  readonly familyKey?: string;
  readonly stateKeys?: readonly string[];
  readonly provenance?: VerifiedColorProvenance;
}

export interface VerifiedColorSource {
  readonly records: Readonly<Record<string, VerifiedColorRecord>>;
  readonly invalidRecordIds: readonly string[];
  get(id: string): VerifiedColorRecord | undefined;
}

export type VerifiedColorValidationResult =
  | { readonly ok: true; readonly record: VerifiedColorRecord }
  | { readonly ok: false; readonly code: string; readonly message: string };

const CANONICAL_BLOCK_ID_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_.-]+$/;

/**
 * Normalizes a candidate block identifier to lowercase namespace:path form.
 * Malformed identifiers return undefined so callers report an explicit error
 * instead of guessing or substituting a default block.
 */
export function normalizeBlockId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (!CANONICAL_BLOCK_ID_PATTERN.test(normalized)) {
    return undefined;
  }
  return normalized;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringTuple3(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    isFiniteNumber(value[0]) &&
    isFiniteNumber(value[1]) &&
    isFiniteNumber(value[2])
  );
}

function sanitizeProvenance(value: unknown): VerifiedColorProvenance | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (!isPlainRecord(value) || typeof value.source !== "string" || value.source.length === 0) {
    return null;
  }
  const provenance: {
    source: string;
    version?: string;
    license?: string;
    measurementMethod?: string;
  } = { source: value.source };
  for (const field of ["version", "license", "measurementMethod"] as const) {
    const entry = value[field];
    if (entry !== undefined) {
      if (typeof entry !== "string" || entry.length === 0) {
        return null;
      }
      provenance[field] = entry;
    }
  }
  return Object.freeze(provenance);
}

/**
 * Validates a verified colour record and returns a deeply frozen copy.
 * No field is synthesized; absent optional metadata stays absent.
 */
export function validateVerifiedColorRecord(value: unknown): VerifiedColorValidationResult {
  if (!isPlainRecord(value)) {
    return Object.freeze({
      ok: false,
      code: "invalid_color_record",
      message: "Verified colour record must be an object",
    });
  }
  const id = normalizeBlockId(value.id);
  if (id === undefined) {
    return Object.freeze({
      ok: false,
      code: "invalid_id",
      message: "Verified colour record requires a canonical block identifier",
    });
  }
  const srgb = value.srgb;
  if (
    !isStringTuple3(srgb) ||
    srgb.some((channel) => channel < 0 || channel > 255)
  ) {
    return Object.freeze({
      ok: false,
      code: "invalid_srgb",
      message: `Verified colour record ${id} has an invalid sRGB triple`,
    });
  }
  const hsv = value.hsv;
  if (!isPlainRecord(hsv)) {
    return Object.freeze({
      ok: false,
      code: "invalid_hsv",
      message: `Verified colour record ${id} has an invalid HSV object`,
    });
  }
  const h = hsv.h;
  const s = hsv.s;
  const v = hsv.v;
  if (
    !isFiniteNumber(h) ||
    !isFiniteNumber(s) ||
    !isFiniteNumber(v) ||
    h < 0 ||
    h >= 360 ||
    s < 0 ||
    s > 1 ||
    v < 0 ||
    v > 1
  ) {
    return Object.freeze({
      ok: false,
      code: "invalid_hsv",
      message: `Verified colour record ${id} has HSV values outside verified ranges`,
    });
  }
  const oklab = value.oklab;
  if (!isStringTuple3(oklab)) {
    return Object.freeze({
      ok: false,
      code: "invalid_oklab",
      message: `Verified colour record ${id} has an invalid Oklab triple`,
    });
  }
  const variance = value.variance;
  if (!isFiniteNumber(variance) || variance < 0) {
    return Object.freeze({
      ok: false,
      code: "invalid_variance",
      message: `Verified colour record ${id} has an invalid variance`,
    });
  }
  const flags = value.flags;
  if (!isFiniteNumber(flags) || !Number.isInteger(flags) || flags < 0) {
    return Object.freeze({
      ok: false,
      code: "invalid_flags",
      message: `Verified colour record ${id} has invalid flags`,
    });
  }

  let familyKey: string | undefined;
  if (value.familyKey !== undefined) {
    if (typeof value.familyKey !== "string" || value.familyKey.trim().length === 0) {
      return Object.freeze({
        ok: false,
        code: "invalid_family_key",
        message: `Verified colour record ${id} has an invalid familyKey`,
      });
    }
    familyKey = value.familyKey;
  }

  let stateKeys: readonly string[] | undefined;
  if (value.stateKeys !== undefined) {
    if (
      !Array.isArray(value.stateKeys) ||
      !value.stateKeys.every((key) => typeof key === "string" && key.length > 0)
    ) {
      return Object.freeze({
        ok: false,
        code: "invalid_state_keys",
        message: `Verified colour record ${id} has invalid stateKeys`,
      });
    }
    stateKeys = Object.freeze([...(value.stateKeys as readonly string[])]);
  }

  const provenance = sanitizeProvenance(value.provenance);
  if (provenance === null) {
    return Object.freeze({
      ok: false,
      code: "invalid_provenance",
      message: `Verified colour record ${id} has invalid provenance`,
    });
  }

  const record: VerifiedColorRecord = Object.freeze({
    id,
    srgb: Object.freeze([srgb[0], srgb[1], srgb[2]] as [number, number, number]),
    hsv: Object.freeze({ h, s, v }),
    oklab: Object.freeze([oklab[0], oklab[1], oklab[2]] as [number, number, number]),
    variance,
    flags,
    ...(familyKey !== undefined ? { familyKey } : {}),
    ...(stateKeys !== undefined ? { stateKeys } : {}),
    ...(provenance !== undefined ? { provenance } : {}),
  });
  return Object.freeze({ ok: true, record });
}

/**
 * Builds an immutable verified colour source. The first valid record for a
 * canonical id wins; invalid or duplicate entries are recorded for diagnostics
 * and inputs are never mutated.
 */
export function createVerifiedColorSource(input: unknown): VerifiedColorSource {
  const collected: Record<string, VerifiedColorRecord> = {};
  const invalidRecordIds: string[] = [];
  if (!Array.isArray(input)) {
    invalidRecordIds.push("<invalid-source>");
  } else {
    for (const raw of input) {
      const validation = validateVerifiedColorRecord(raw);
      if (!validation.ok) {
        const label = isPlainRecord(raw) && typeof raw.id === "string" ? raw.id : "<invalid>";
        invalidRecordIds.push(label);
        continue;
      }
      const record = validation.record;
      if (Object.prototype.hasOwnProperty.call(collected, record.id)) {
        invalidRecordIds.push(record.id);
        continue;
      }
      collected[record.id] = record;
    }
  }

  const sortedRecords: Record<string, VerifiedColorRecord> = {};
  for (const id of Object.keys(collected).sort()) {
    const record = collected[id];
    if (record !== undefined) {
      sortedRecords[id] = record;
    }
  }
  const frozenRecords = Object.freeze(sortedRecords);
  const frozenInvalid = Object.freeze(invalidRecordIds.slice());
  const source: VerifiedColorSource = {
    records: frozenRecords,
    invalidRecordIds: frozenInvalid,
    get(id: string): VerifiedColorRecord | undefined {
      const canonical = normalizeBlockId(id);
      if (canonical === undefined) {
        return undefined;
      }
      return Object.prototype.hasOwnProperty.call(frozenRecords, canonical)
        ? frozenRecords[canonical]
        : undefined;
    },
  };
  return Object.freeze(source);
}
