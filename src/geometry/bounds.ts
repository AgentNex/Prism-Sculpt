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

export interface HeightRange {
  readonly min: number;
  readonly max: number;
}

export interface ChunkCoordinates {
  readonly x: number;
  readonly z: number;
}

export const CHUNK_SIZE = 16;

function isObjectRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readSafeInteger(value: object, field: string, label: string): number {
  const coordinate: unknown = Reflect.get(value, field);
  if (typeof coordinate !== "number" || !Number.isSafeInteger(coordinate)) {
    throw new RangeError(
      `${label}.${field} must be a finite safe integer; received ${String(coordinate)}`,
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

/**
 * Validates a dimension height range. Bedrock height bounds are inclusive and
 * must be finite safe integers with min <= max.
 */
export function normalizeHeightRange(value: unknown): HeightRange {
  if (!isObjectRecord(value)) {
    throw new Error("Height range must be an object with integer min and max");
  }
  const min = readSafeInteger(value, "min", "height");
  const max = readSafeInteger(value, "max", "height");
  if (min > max) {
    throw new RangeError(`Height range min (${min}) must be less than or equal to max (${max})`);
  }
  return Object.freeze({ min, max });
}

/**
 * Returns the inclusive intersection of two bounds, or undefined when they do
 * not overlap on every axis. Reversed corners are normalized first.
 */
export function intersectBounds(left: unknown, right: unknown): BlockBounds | undefined {
  const first = normalizeBlockBounds(left);
  const second = normalizeBlockBounds(right);
  const minX = Math.max(first.min.x, second.min.x);
  const minY = Math.max(first.min.y, second.min.y);
  const minZ = Math.max(first.min.z, second.min.z);
  const maxX = Math.min(first.max.x, second.max.x);
  const maxY = Math.min(first.max.y, second.max.y);
  const maxZ = Math.min(first.max.z, second.max.z);
  if (minX > maxX || minY > maxY || minZ > maxZ) {
    return undefined;
  }
  return Object.freeze({
    min: Object.freeze({ x: minX, y: minY, z: minZ }),
    max: Object.freeze({ x: maxX, y: maxY, z: maxZ }),
  });
}

export function boundsIntersect(left: unknown, right: unknown): boolean {
  return intersectBounds(left, right) !== undefined;
}

/**
 * Clamps a bounds box's Y extent to a dimension height range while preserving
 * X/Z. Returns undefined when the box lies completely outside the height range.
 */
export function clampBoundsToHeight(
  bounds: unknown,
  heightRange: unknown,
): BlockBounds | undefined {
  const normalized = normalizeBlockBounds(bounds);
  const height = normalizeHeightRange(heightRange);
  const minY = Math.max(normalized.min.y, height.min);
  const maxY = Math.min(normalized.max.y, height.max);
  if (minY > maxY) {
    return undefined;
  }
  return Object.freeze({
    min: Object.freeze({ x: normalized.min.x, y: minY, z: normalized.min.z }),
    max: Object.freeze({ x: normalized.max.x, y: maxY, z: normalized.max.z }),
  });
}

/**
 * Converts a block column to floor-based chunk coordinates. Negative block
 * coordinates use Math.floor so -1 belongs to chunk -1, not chunk 0.
 */
export function blockToChunkCoordinates(position: unknown): ChunkCoordinates {
  if (!isObjectRecord(position)) {
    throw new Error("Chunk position must be an object with integer x and z coordinates");
  }
  const x = readSafeInteger(position, "x", "chunk position");
  const z = readSafeInteger(position, "z", "chunk position");
  return Object.freeze({
    x: Math.floor(x / CHUNK_SIZE),
    z: Math.floor(z / CHUNK_SIZE),
  });
}

export function getChunkKey(position: unknown): string {
  const chunk = blockToChunkCoordinates(position);
  return `${chunk.x},${chunk.z}`;
}

/**
 * Lists every unique chunk key touched by inclusive bounds in deterministic
 * ascending chunk-X then chunk-Z order for unloaded-chunk sampling.
 */
export function collectChunkKeys(bounds: unknown): readonly string[] {
  const normalized = normalizeBlockBounds(bounds);
  calculateBoundsVolume(normalized);
  const minChunkX = Math.floor(normalized.min.x / CHUNK_SIZE);
  const maxChunkX = Math.floor(normalized.max.x / CHUNK_SIZE);
  const minChunkZ = Math.floor(normalized.min.z / CHUNK_SIZE);
  const maxChunkZ = Math.floor(normalized.max.z / CHUNK_SIZE);
  const keys: string[] = [];
  for (let chunkX = minChunkX; chunkX <= maxChunkX; chunkX += 1) {
    for (let chunkZ = minChunkZ; chunkZ <= maxChunkZ; chunkZ += 1) {
      keys.push(`${chunkX},${chunkZ}`);
    }
  }
  return Object.freeze(keys);
}
