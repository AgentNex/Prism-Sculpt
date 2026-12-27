/**
 * Pure deterministic chunk slicing over inclusive block bounds.
 *
 * Ordering contract:
 * - Slices are ordered by ascending slice min x, then min y, then min z.
 * - Positions within a slice (and within a batch) iterate x outermost, then y,
 *   then z innermost (z changes fastest).
 * Every intended coordinate is covered exactly once; edge slices are partial
 * when their volume is smaller than the configured slice volume.
 */
import {
  DEFAULT_WORK_SLICE_CONFIG,
  validateWorkSliceConfig,
  type WorkSliceConfig,
} from "../core/config.js";
import {
  calculateBoundsVolume,
  normalizeBlockBounds,
  type BlockBounds,
  type BlockPosition,
} from "./bounds.js";

export interface ChunkSlice {
  readonly index: number;
  readonly bounds: BlockBounds;
  readonly min: BlockPosition;
  readonly max: BlockPosition;
  readonly volume: number;
  readonly isPartial: boolean;
}

export interface WorkBatch {
  readonly index: number;
  readonly sliceIndex: number;
  readonly positions: readonly BlockPosition[];
  readonly count: number;
}

function resolveSliceConfig(config: unknown): WorkSliceConfig {
  if (config === undefined) {
    return validateWorkSliceConfig(DEFAULT_WORK_SLICE_CONFIG);
  }
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    throw new Error(
      "Slice config must be an object with positive integer x, y, z, and maxBlocksPerTick",
    );
  }
  const x = Reflect.get(config, "x") as unknown;
  const y = Reflect.get(config, "y") as unknown;
  const z = Reflect.get(config, "z") as unknown;
  const maxBlocksPerTick = Reflect.get(config, "maxBlocksPerTick") as unknown;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof z !== "number" ||
    typeof maxBlocksPerTick !== "number"
  ) {
    throw new Error(
      "Slice config fields x, y, z, and maxBlocksPerTick must all be numbers",
    );
  }
  return validateWorkSliceConfig({ x, y, z, maxBlocksPerTick });
}

function buildSlices(bounds: unknown, config: WorkSliceConfig): readonly ChunkSlice[] {
  const normalized = normalizeBlockBounds(bounds);
  calculateBoundsVolume(normalized);
  const spanX = normalized.max.x - normalized.min.x + 1;
  const spanY = normalized.max.y - normalized.min.y + 1;
  const spanZ = normalized.max.z - normalized.min.z + 1;
  const configuredVolume = config.x * config.y * config.z;
  const slices: ChunkSlice[] = [];
  let index = 0;

  for (let xOffset = 0; xOffset < spanX; xOffset += config.x) {
    const xCount = Math.min(config.x, spanX - xOffset);
    const minX = normalized.min.x + xOffset;
    const maxX = minX + xCount - 1;
    for (let yOffset = 0; yOffset < spanY; yOffset += config.y) {
      const yCount = Math.min(config.y, spanY - yOffset);
      const minY = normalized.min.y + yOffset;
      const maxY = minY + yCount - 1;
      for (let zOffset = 0; zOffset < spanZ; zOffset += config.z) {
        const zCount = Math.min(config.z, spanZ - zOffset);
        const minZ = normalized.min.z + zOffset;
        const maxZ = minZ + zCount - 1;
        const min = Object.freeze({ x: minX, y: minY, z: minZ });
        const max = Object.freeze({ x: maxX, y: maxY, z: maxZ });
        const volume = xCount * yCount * zCount;
        slices.push(
          Object.freeze({
            index,
            bounds: Object.freeze({ min, max }),
            min,
            max,
            volume,
            isPartial: volume < configuredVolume,
          }),
        );
        index += 1;
      }
    }
  }
  return Object.freeze(slices);
}

/**
 * Splits inclusive bounds into deterministic slices. Invalid bounds/config
 * throw descriptive errors; reversed corners are normalized first.
 */
export function sliceBounds(
  bounds: BlockBounds,
  config?: WorkSliceConfig,
): readonly ChunkSlice[] {
  const resolvedConfig = resolveSliceConfig(config);
  return buildSlices(bounds, resolvedConfig);
}

/**
 * Yields frozen positions for one slice descriptor in the documented x/y/z
 * order. Validates the descriptor bounds even when iteration is lazy.
 */
export function* iterateSlicePositions(
  slice: ChunkSlice,
): Generator<BlockPosition, void, unknown> {
  if (typeof slice !== "object" || slice === null || Array.isArray(slice)) {
    throw new Error("Slice descriptor must be an object with bounds");
  }
  const bounds = normalizeBlockBounds(Reflect.get(slice, "bounds") as unknown);
  const volume = calculateBoundsVolume(bounds);
  if (volume === 0) {
    return;
  }
  const spanX = bounds.max.x - bounds.min.x + 1;
  const spanY = bounds.max.y - bounds.min.y + 1;
  const spanZ = bounds.max.z - bounds.min.z + 1;
  for (let xOffset = 0; xOffset < spanX; xOffset += 1) {
    const x = bounds.min.x + xOffset;
    for (let yOffset = 0; yOffset < spanY; yOffset += 1) {
      const y = bounds.min.y + yOffset;
      for (let zOffset = 0; zOffset < spanZ; zOffset += 1) {
        yield Object.freeze({ x, y, z: bounds.min.z + zOffset });
      }
    }
  }
}

/**
 * Streams work batches bounded by config.maxBlocksPerTick. Batches never span
 * slice boundaries, and together cover every coordinate exactly once.
 */
export function* iterateWorkBatches(
  bounds: BlockBounds,
  config?: WorkSliceConfig,
): Generator<WorkBatch, void, unknown> {
  const resolvedConfig = resolveSliceConfig(config);
  const slices = buildSlices(bounds, resolvedConfig);
  let batchIndex = 0;

  for (let sliceIndex = 0; sliceIndex < slices.length; sliceIndex += 1) {
    const slice = slices[sliceIndex];
    if (slice === undefined) {
      continue;
    }
    let positions: BlockPosition[] = [];
    for (const position of iterateSlicePositions(slice)) {
      positions.push(position);
      if (positions.length >= resolvedConfig.maxBlocksPerTick) {
        yield Object.freeze({
          index: batchIndex,
          sliceIndex,
          positions: Object.freeze(positions),
          count: positions.length,
        });
        batchIndex += 1;
        positions = [];
      }
    }
    if (positions.length > 0) {
      yield Object.freeze({
        index: batchIndex,
        sliceIndex,
        positions: Object.freeze(positions),
        count: positions.length,
      });
      batchIndex += 1;
    }
  }
}
