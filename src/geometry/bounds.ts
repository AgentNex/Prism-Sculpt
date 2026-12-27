/**
 * Pure inclusive block bounds and position helpers.
 * Coordinates are validated as finite safe integers; negative coordinates are
 * valid. Bounds are normalized so min <= max on every axis.
 */

export interface BlockPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BlockBounds {
  readonly min: BlockPosition;
  readonly max: BlockPosition;
}

function isObjectRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readSafeInteger(value: object, axis: "x" | "y" | "z", label: string): number {
  const coordinate: unknown = Reflect.get(value, axis);
  if (typeof coordinate !== "number" || !Number.isSafeInteger(coordinate)) {
    throw new RangeError(
      `${label}.${axis} must be a finite safe integer; received ${String(coordinate)}`,
    );
  }
  return coordinate;
}

/**
 * Validates a block position and returns a frozen canonical copy.
 */
export function normalizeBlockPosition(value: unknown, label = "position"): BlockPosition {
  if (!isObjectRecord(value)) {
    throw new Error(`${label} must be an object with integer x, y, and z coordinates`);
  }
  const x = readSafeInteger(value, "x", label);
  const y = readSafeInteger(value, "y", label);
  const z = readSafeInteger(value, "z", label);
  return Object.freeze({ x, y, z });
}

/**
 * Validates min/max corners and normalizes reversed corners per axis.
 * Returns new frozen objects and never mutates the input.
 */
export function normalizeBlockBounds(value: unknown): BlockBounds {
  if (!isObjectRecord(value)) {
    throw new Error("Block bounds must be an object with min and max positions");
  }
  const rawMin: unknown = Reflect.get(value, "min");
  const rawMax: unknown = Reflect.get(value, "max");
  const minInput = normalizeBlockPosition(rawMin, "bounds.min");
  const maxInput = normalizeBlockPosition(rawMax, "bounds.max");
  const min = Object.freeze({
    x: Math.min(minInput.x, maxInput.x),
    y: Math.min(minInput.y, maxInput.y),
    z: Math.min(minInput.z, maxInput.z),
  });
  const max = Object.freeze({
    x: Math.max(minInput.x, maxInput.x),
    y: Math.max(minInput.y, maxInput.y),
    z: Math.max(minInput.z, maxInput.z),
  });
  return Object.freeze({ min, max });
}

/**
 * Inclusive volume of a bounds box. Computed with BigInt so extreme valid
 * integer corners cannot silently round past Number.MAX_SAFE_INTEGER.
 */
export function calculateBoundsVolume(bounds: unknown): number {
  const normalized = normalizeBlockBounds(bounds);
  const width = BigInt(normalized.max.x) - BigInt(normalized.min.x) + 1n;
  const height = BigInt(normalized.max.y) - BigInt(normalized.min.y) + 1n;
  const depth = BigInt(normalized.max.z) - BigInt(normalized.min.z) + 1n;
  const volume = width * height * depth;
  if (volume > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(
      `Block bounds volume exceeds the safe integer range: ${volume.toString()}`,
    );
  }
  return Number(volume);
}

export function containsBlockPosition(bounds: unknown, position: unknown): boolean {
  const normalizedBounds = normalizeBlockBounds(bounds);
  const normalizedPosition = normalizeBlockPosition(position);
  return (
    normalizedPosition.x >= normalizedBounds.min.x &&
    normalizedPosition.x <= normalizedBounds.max.x &&
    normalizedPosition.y >= normalizedBounds.min.y &&
    normalizedPosition.y <= normalizedBounds.max.y &&
    normalizedPosition.z >= normalizedBounds.min.z &&
    normalizedPosition.z <= normalizedBounds.max.z
  );
}

export function blockPositionsEqual(left: unknown, right: unknown): boolean {
  const normalizedLeft = normalizeBlockPosition(left, "left position");
  const normalizedRight = normalizeBlockPosition(right, "right position");
  return (
    normalizedLeft.x === normalizedRight.x &&
    normalizedLeft.y === normalizedRight.y &&
    normalizedLeft.z === normalizedRight.z
  );
}
