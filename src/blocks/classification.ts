/**
 * Conservative block classification. Only explicit verified metadata is used;
 * identifiers and display names are never inspected.
 */
import { BLOCK_CATEGORIES, isPlainRecord, type BlockCategory } from "./types.js";

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(BLOCK_CATEGORIES);

export function isBlockCategory(value: unknown): value is BlockCategory {
  return typeof value === "string" && CATEGORY_SET.has(value);
}

export function classifyBlock(metadata: unknown): BlockCategory {
  if (!isPlainRecord(metadata)) {
    return "unknown";
  }
  const source = metadata.source;
  if (source !== "stable_api_probe" && source !== "trusted_bundled_metadata") {
    return "unknown";
  }
  if (metadata.category !== undefined) {
    return isBlockCategory(metadata.category) ? metadata.category : "unknown";
  }
  if (metadata.solidity === "full_cube") {
    return "full_solid";
  }
  if (metadata.gravityAffected === true) {
    return "gravity_affected";
  }
  if (metadata.liquidRelated === true) {
    return "liquid_related";
  }
  if (metadata.interactive === true) {
    return "interactive";
  }
  return "unknown";
}
