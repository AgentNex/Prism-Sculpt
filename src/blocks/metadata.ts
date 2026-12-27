/**
 * Validation and sanitization for descriptor metadata. Metadata is accepted
 * only from explicitly verified sources; unknown fields are stripped and never
 * inferred from an identifier or display name.
 */
import { isBlockCategory } from "./classification.js";
import {
  isPlainRecord,
  normalizeBlockId,
  type BlockCategory,
  type BlockSolidity,
  type DiscoveredBlockDescriptor,
  type VerifiedBlockMetadata,
  type VerifiedMetadataSource,
} from "./types.js";

const SOLIDITY_VALUES: readonly BlockSolidity[] = ["full_cube", "partial", "non_solid"];

export type MetadataValidationResult =
  | { readonly ok: true; readonly metadata: VerifiedBlockMetadata }
  | { readonly ok: false; readonly code: "invalid_metadata"; readonly message: string };

export type DescriptorNormalizationResult =
  | { readonly ok: true; readonly descriptor: DiscoveredBlockDescriptor }
  | { readonly ok: false; readonly code: "invalid_id" | "invalid_descriptor" | "invalid_metadata"; readonly message: string };

function isVerifiedSource(value: unknown): value is VerifiedMetadataSource {
  return value === "stable_api_probe" || value === "trusted_bundled_metadata";
}

function isSolidity(value: unknown): value is BlockSolidity {
  return typeof value === "string" && (SOLIDITY_VALUES as readonly string[]).includes(value);
}

/**
 * Validates and returns a frozen, field-filtered metadata object. If any known
 * field is present with an invalid type or value the whole metadata is rejected.
 */
export function sanitizeVerifiedMetadata(value: unknown): MetadataValidationResult {
  if (!isPlainRecord(value)) {
    return Object.freeze({
      ok: false,
      code: "invalid_metadata",
      message: "Metadata must be an object",
    });
  }
  const source = value.source;
  if (!isVerifiedSource(source)) {
    return Object.freeze({
      ok: false,
      code: "invalid_metadata",
      message: "Metadata source must be a verified metadata source",
    });
  }

  let category: BlockCategory | undefined;
  if (value.category !== undefined) {
    if (!isBlockCategory(value.category)) {
      return Object.freeze({
        ok: false,
        code: "invalid_metadata",
        message: "Metadata category is not a verified block category",
      });
    }
    category = value.category;
  }

  let solidity: BlockSolidity | undefined;
  if (value.solidity !== undefined) {
    if (!isSolidity(value.solidity)) {
      return Object.freeze({
        ok: false,
        code: "invalid_metadata",
        message: "Metadata solidity is not a verified solidity value",
      });
    }
    solidity = value.solidity;
  }

  const booleanFields = ["safeToReplace", "gravityAffected", "interactive", "liquidRelated"] as const;
  const booleans: Partial<Record<(typeof booleanFields)[number], boolean>> = {};
  for (const field of booleanFields) {
    const entry = value[field];
    if (entry !== undefined) {
      if (typeof entry !== "boolean") {
        return Object.freeze({
          ok: false,
          code: "invalid_metadata",
          message: `Metadata field ${field} must be a boolean when present`,
        });
      }
      booleans[field] = entry;
    }
  }

  let familyKey: string | undefined;
  if (value.familyKey !== undefined) {
    if (typeof value.familyKey !== "string" || value.familyKey.trim().length === 0) {
      return Object.freeze({
        ok: false,
        code: "invalid_metadata",
        message: "Metadata familyKey must be a non-empty string when present",
      });
    }
    familyKey = value.familyKey;
  }

  let stateKeys: readonly string[] | undefined;
  if (value.stateKeys !== undefined) {
    if (
      !Array.isArray(value.stateKeys) ||
      !value.stateKeys.every((key) => typeof key === "string" && key.trim().length > 0)
    ) {
      return Object.freeze({
        ok: false,
        code: "invalid_metadata",
        message: "Metadata stateKeys must be an array of non-empty strings when present",
      });
    }
    const keys: string[] = [];
    for (const key of value.stateKeys) {
      if (typeof key === "string") {
        keys.push(key);
      }
    }
    stateKeys = Object.freeze(keys);
  }

  let verifiedAtApiVersion: string | undefined;
  if (value.verifiedAtApiVersion !== undefined) {
    if (typeof value.verifiedAtApiVersion !== "string" || value.verifiedAtApiVersion.trim().length === 0) {
      return Object.freeze({
        ok: false,
        code: "invalid_metadata",
        message: "Metadata verifiedAtApiVersion must be a non-empty string when present",
      });
    }
    verifiedAtApiVersion = value.verifiedAtApiVersion;
  }

  const metadata: VerifiedBlockMetadata = Object.freeze({
    ...(category !== undefined ? { category } : {}),
    ...(solidity !== undefined ? { solidity } : {}),
    ...(booleans.safeToReplace !== undefined ? { safeToReplace: booleans.safeToReplace } : {}),
    ...(booleans.gravityAffected !== undefined ? { gravityAffected: booleans.gravityAffected } : {}),
    ...(booleans.interactive !== undefined ? { interactive: booleans.interactive } : {}),
    ...(booleans.liquidRelated !== undefined ? { liquidRelated: booleans.liquidRelated } : {}),
    ...(familyKey !== undefined ? { familyKey } : {}),
    ...(stateKeys !== undefined ? { stateKeys } : {}),
    source,
    ...(verifiedAtApiVersion !== undefined ? { verifiedAtApiVersion } : {}),
  });
  return Object.freeze({ ok: true, metadata });
}

/**
 * Validates a descriptor for direct registry registration. Returns structured
 * errors rather than throwing so callers can decide how to surface them.
 */
export function normalizeDiscoveredDescriptor(value: unknown): DescriptorNormalizationResult {
  if (!isPlainRecord(value)) {
    return Object.freeze({
      ok: false,
      code: "invalid_descriptor",
      message: "Block descriptor must be an object",
    });
  }
  const canonical = normalizeBlockId(value.id);
  if (canonical === undefined) {
    return Object.freeze({
      ok: false,
      code: "invalid_id",
      message: "Block descriptor requires a canonical namespace:path identifier",
    });
  }
  if (value.source !== "stable-api") {
    return Object.freeze({
      ok: false,
      code: "invalid_descriptor",
      message: `Block descriptor ${canonical} must declare source "stable-api"`,
    });
  }
  if (Object.prototype.hasOwnProperty.call(value, "metadata") && value.metadata !== undefined) {
    const metadataResult = sanitizeVerifiedMetadata(value.metadata);
    if (!metadataResult.ok) {
      return Object.freeze({
        ok: false,
        code: "invalid_metadata",
        message: metadataResult.message,
      });
    }
    return Object.freeze({
      ok: true,
      descriptor: Object.freeze({
        id: canonical,
        source: "stable-api" as const,
        metadata: metadataResult.metadata,
      }),
    });
  }
  return Object.freeze({
    ok: true,
    descriptor: Object.freeze({ id: canonical, source: "stable-api" as const }),
  });
}

/**
 * Deterministic fingerprint used only to compare already-sanitized metadata
 * values for equality during registry revalidation.
 */
export function metadataFingerprint(metadata: VerifiedBlockMetadata | undefined): string {
  if (metadata === undefined) {
    return "";
  }
  return JSON.stringify([
    metadata.category ?? null,
    metadata.solidity ?? null,
    metadata.safeToReplace ?? null,
    metadata.gravityAffected ?? null,
    metadata.interactive ?? null,
    metadata.liquidRelated ?? null,
    metadata.familyKey ?? null,
    metadata.stateKeys !== undefined ? [...metadata.stateKeys] : null,
    metadata.source,
    metadata.verifiedAtApiVersion ?? null,
  ]);
}
