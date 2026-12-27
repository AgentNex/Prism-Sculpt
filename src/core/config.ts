/**
 * Pure configuration contract for future sliced world operations.
 * Phase 1 ships no editing operations; these values are foundational defaults only.
 */
export const PRISMSCULPT_NAMESPACE = "prismsculpt";
export const DEFAULT_SLICE_SIZE = 16;
export const DEFAULT_MAX_BLOCKS_PER_TICK = 256;

export interface WorkSliceConfig {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly maxBlocksPerTick: number;
}

export const DEFAULT_WORK_SLICE_CONFIG: WorkSliceConfig = Object.freeze({
  x: DEFAULT_SLICE_SIZE,
  y: DEFAULT_SLICE_SIZE,
  z: DEFAULT_SLICE_SIZE,
  maxBlocksPerTick: DEFAULT_MAX_BLOCKS_PER_TICK,
});

function assertPositiveInteger(field: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${field} must be a positive integer >= 1; received ${String(value)}`);
  }
}

export function validateWorkSliceConfig(input: WorkSliceConfig): WorkSliceConfig {
  assertPositiveInteger("x", input.x);
  assertPositiveInteger("y", input.y);
  assertPositiveInteger("z", input.z);

  const volume = input.x * input.y * input.z;
  if (volume > 4096) {
    throw new Error(
      `Work slice volume must be <= 4096; received ${input.x}*${input.y}*${input.z} = ${volume}`,
    );
  }

  assertPositiveInteger("maxBlocksPerTick", input.maxBlocksPerTick);

  return Object.freeze({
    x: input.x,
    y: input.y,
    z: input.z,
    maxBlocksPerTick: input.maxBlocksPerTick,
  });
}
