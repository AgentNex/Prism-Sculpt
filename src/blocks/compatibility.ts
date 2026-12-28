/**
 * Capability derivation, feature gating, Shape Lock compatibility, and
 * colour-critical candidate eligibility. Capability states are orthogonal to
 * colour verification and availability; unknown never becomes supported.
 */
import {
  isPlainRecord,
  type BlockCapabilities,
  type CapabilityStatus,
  type ColorCandidateOptions,
  type RegisteredBlockRecord,
  type VerifiedColorRecord,
  type VerifiedColorSource,
} from "./types.js";

const UNKNOWN_CAPABILITIES: BlockCapabilities = Object.freeze({
  full_cube: "unknown",
  safe_replace: "unknown",
  shape_lock: "unknown",
  gravity_affected: "unknown",
  interactive: "unknown",
  liquid_related: "unknown",
});

function booleanCapability(value: unknown): CapabilityStatus {
  if (value === true) {
    return "verified";
  }
  if (value === false) {
    return "unsupported";
  }
  return "unknown";
}

export function deriveCapabilities(metadata: unknown): BlockCapabilities {
  if (!isPlainRecord(metadata)) {
    return UNKNOWN_CAPABILITIES;
  }
  const source = metadata.source;
  if (source !== "stable_api_probe" && source !== "trusted_bundled_metadata") {
    return UNKNOWN_CAPABILITIES;
  }

  const solidity = metadata.solidity;
  const fullCube: CapabilityStatus =
    solidity === "full_cube"
      ? "verified"
      : solidity === "partial" || solidity === "non_solid"
        ? "unsupported"
        : "unknown";

  const familyKey = metadata.familyKey;
  const stateKeys = metadata.stateKeys;
  const hasFamily = typeof familyKey === "string" && familyKey.trim().length > 0;
  const hasStateKeys =
    Array.isArray(stateKeys) &&
    stateKeys.length > 0 &&
    stateKeys.every((key) => typeof key === "string" && key.trim().length > 0);
  const shapeLock: CapabilityStatus = hasFamily && hasStateKeys ? "verified" : "unknown";

  return Object.freeze({
    full_cube: fullCube,
    safe_replace: booleanCapability(metadata.safeToReplace),
    shape_lock: shapeLock,
    gravity_affected: booleanCapability(metadata.gravityAffected),
    interactive: booleanCapability(metadata.interactive),
    liquid_related: booleanCapability(metadata.liquidRelated),
  });
}

export type CapabilityCheckResult =
  | { readonly ok: true; readonly capability: string; readonly status: "verified" }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly capability?: string;
      readonly status?: CapabilityStatus;
    };

function failCapability(
  code: string,
  message: string,
  capability?: string,
  status?: CapabilityStatus,
): CapabilityCheckResult {
  return Object.freeze({
    ok: false,
    code,
    message,
    ...(capability !== undefined ? { capability } : {}),
    ...(status !== undefined ? { status } : {}),
  });
}

export function checkCapability(
  record: RegisteredBlockRecord | undefined,
  capability: string,
): CapabilityCheckResult {
  if (record === undefined || record === null) {
    return failCapability("not_registered", "Block is not registered");
  }
  if (!record.available) {
    return failCapability(
      "unavailable_block",
      `Block ${record.id} is unavailable; the operation cannot proceed`,
      capability,
    );
  }
  if (
    typeof capability !== "string" ||
    capability.length === 0 ||
    !isPlainRecord(record.capabilities) ||
    !Object.prototype.hasOwnProperty.call(record.capabilities, capability)
  ) {
    return failCapability(
      "unknown_capability",
      `Capability ${String(capability)} is not known for block ${record.id}`,
      capability,
    );
  }
  const status = record.capabilities[capability];
  if (status === "verified") {
    return Object.freeze({ ok: true, capability, status: "verified" as const });
  }
  if (status === "unsupported") {
    return failCapability(
      "unsupported_capability",
      `Block ${record.id} does not support capability ${capability}`,
      capability,
      status,
    );
  }
  if (status === "unknown") {
    if (!record.metadataVerified) {
      return failCapability(
        "metadata_unverified",
        `Block ${record.id} metadata is not verified; capability ${capability} remains unknown`,
        capability,
        status,
      );
    }
    return failCapability(
      "capability_unknown",
      `Block ${record.id} has no verified value for capability ${capability}`,
      capability,
      status,
    );
  }
  return failCapability(
    "unknown_capability",
    `Capability ${capability} is not recorded for block ${record.id}`,
    capability,
  );
}

export type ShapeLockResult =
  | { readonly ok: true; readonly fromId: string; readonly toId: string; readonly familyKey: string }
  | { readonly ok: false; readonly code: string; readonly message: string };

function failShapeLock(code: string, message: string): ShapeLockResult {
  return Object.freeze({ ok: false, code, message });
}

function stateKeySignature(keys: readonly string[]): string {
  return [...keys].sort().join("\u0000");
}

export function checkShapeLockCompatibility(
  fromRecord: RegisteredBlockRecord | undefined,
  toRecord: RegisteredBlockRecord | undefined,
): ShapeLockResult {
  if (fromRecord === undefined || fromRecord === null) {
    return failShapeLock("missing_from", "Shape Lock requires a source block record");
  }
  if (toRecord === undefined || toRecord === null) {
    return failShapeLock("missing_to", "Shape Lock requires a target block record");
  }
  if (!fromRecord.available || !toRecord.available) {
    return failShapeLock("unavailable", "Shape Lock requires both blocks to be available");
  }
  if (
    !fromRecord.metadataVerified ||
    !toRecord.metadataVerified ||
    fromRecord.metadata === undefined ||
    toRecord.metadata === undefined
  ) {
    return failShapeLock(
      "metadata_unverified",
      "Shape Lock requires verified metadata for both blocks",
    );
  }
  const fromFamily = fromRecord.metadata.familyKey;
  const toFamily = toRecord.metadata.familyKey;
  if (
    typeof fromFamily !== "string" ||
    typeof toFamily !== "string" ||
    fromFamily.length === 0 ||
    toFamily.length === 0 ||
    fromFamily !== toFamily
  ) {
    return failShapeLock(
      "family_mismatch",
      `Shape Lock requires matching shape families between ${fromRecord.id} and ${toRecord.id}`,
    );
  }
  const fromStates = fromRecord.metadata.stateKeys;
  const toStates = toRecord.metadata.stateKeys;
  if (
    fromStates === undefined ||
    toStates === undefined ||
    fromStates.length === 0 ||
    toStates.length === 0
  ) {
    return failShapeLock(
      "state_keys_unknown",
      "Shape Lock requires verified block state keys for both blocks",
    );
  }
  if (stateKeySignature(fromStates) !== stateKeySignature(toStates)) {
    return failShapeLock(
      "state_key_mismatch",
      `Shape Lock state keys differ between ${fromRecord.id} and ${toRecord.id}`,
    );
  }
  return Object.freeze({
    ok: true,
    fromId: fromRecord.id,
    toId: toRecord.id,
    familyKey: fromFamily,
  });
}

export type ColorEligibilityResult =
  | {
      readonly ok: true;
      readonly id: string;
      readonly record: RegisteredBlockRecord;
      readonly color: VerifiedColorRecord;
    }
  | { readonly ok: false; readonly code: string; readonly message: string };

function failColor(code: string, message: string): ColorEligibilityResult {
  return Object.freeze({ ok: false, code, message });
}

export function validateColorCandidateOptions(options: ColorCandidateOptions | undefined): void {
  if (options === undefined) {
    return;
  }
  if (!isPlainRecord(options)) {
    throw new TypeError("Colour candidate options must be an object");
  }
  const requiredFlags = options.requiredFlags;
  if (requiredFlags !== undefined) {
    if (
      typeof requiredFlags !== "number" ||
      !Number.isInteger(requiredFlags) ||
      requiredFlags < 0
    ) {
      throw new RangeError("requiredFlags must be a non-negative integer");
    }
  }
  const requiredCapabilities = options.requiredCapabilities;
  if (requiredCapabilities !== undefined) {
    if (
      !Array.isArray(requiredCapabilities) ||
      !requiredCapabilities.every((entry) => typeof entry === "string")
    ) {
      throw new TypeError("requiredCapabilities must be an array of capability names");
    }
  }
}

export function isColorCriticalEligible(
  record: RegisteredBlockRecord | undefined,
  colorSource: VerifiedColorSource,
  options: ColorCandidateOptions = {},
): ColorEligibilityResult {
  validateColorCandidateOptions(options);
  if (record === undefined || record === null) {
    return failColor("not_registered", "Colour-critical features require a registered block");
  }
  if (!record.available) {
    return failColor("unavailable", `Block ${record.id} is unavailable for colour-critical use`);
  }
  if (record.colorStatus !== "color_verified") {
    return failColor(
      "color_unverified",
      `Block ${record.id} has no verified colour record and is excluded from colour-critical features`,
    );
  }
  const color = colorSource.get(record.id);
  if (color === undefined) {
    return failColor(
      "color_unverified",
      `Block ${record.id} has no valid verified colour record in the immutable colour source`,
    );
  }
  const requiredFlags = options.requiredFlags;
  if (
    requiredFlags !== undefined &&
    (color.flags & requiredFlags) !== requiredFlags
  ) {
    return failColor(
      "flags_unmet",
      `Block ${record.id} verified colour flags do not satisfy required flags`,
    );
  }
  const requiredCapabilities = options.requiredCapabilities ?? [];
  for (const capability of requiredCapabilities) {
    const check = checkCapability(record, capability);
    if (!check.ok) {
      return failColor(check.code, check.message);
    }
  }
  return Object.freeze({ ok: true, id: record.id, record, color });
}
