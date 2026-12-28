/**
 * Deterministic Bayer ordered dithering and seeded 3D Simplex-noise dithering.
 * Pure module: no Minecraft imports. All coordinates are anchored explicitly
 * and every noise field is reproducible from its seed.
 */
import type { ColorCandidate } from "../blocks/types.js";
import { evaluateGradientTarget, type GradientTarget } from "./gradient.js";
import {
  COLOR_WEIGHT_VARIANCE,
  selectNearestCandidate,
  type ScoredCandidate,
} from "./palette.js";
import { DEFAULT_DITHER_SETTINGS, type Oklab } from "./types.js";

type BayerMatrix = readonly (readonly number[])[];

const BAYER_CACHE = new Map<number, BayerMatrix>();

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function validateInteger(value: unknown, label: string): number {
  if (!isFiniteNumber(value) || !Number.isInteger(value)) {
    throw new RangeError(`${label} must be a finite integer`);
  }
  return value;
}

function validateUnit(value: unknown, label: string): number {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a finite number in [0, 1]`);
  }
  return value;
}

/**
 * Standard recursive Bayer matrix. `size` must be a power of two from 2 to 64.
 * Rows and the matrix itself are frozen and cached.
 */
export function bayerMatrix(size: unknown): BayerMatrix {
  const n = validateInteger(size, "Bayer matrix size");
  if (n < 2 || n > 64 || (n & (n - 1)) !== 0) {
    throw new RangeError("Bayer matrix size must be a power of two in [2, 64]");
  }
  const cached = BAYER_CACHE.get(n);
  if (cached !== undefined) {
    return cached;
  }
  let matrix: number[][];
  if (n === 2) {
    matrix = [
      [0, 2],
      [3, 1],
    ];
  } else {
    const half = bayerMatrix(n / 2);
    matrix = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
    for (let y = 0; y < n / 2; y += 1) {
      const row = half[y] ?? [];
      for (let x = 0; x < n / 2; x += 1) {
        const base = (row[x] ?? 0) * 4;
        matrix[y]![x] = base;
        matrix[y]![x + n / 2] = base + 2;
        matrix[y + n / 2]![x] = base + 3;
        matrix[y + n / 2]![x + n / 2] = base + 1;
      }
    }
  }
  const frozen = Object.freeze(matrix.map((row) => Object.freeze(row)));
  BAYER_CACHE.set(n, frozen);
  return frozen;
}

/**
 * Normalized Bayer threshold q = (B(x,y) + 0.5) / n² for the rank at
 * ((x mod n + n) mod n, (y mod n + n) mod n). Coordinates must be integers.
 */
export function bayerThreshold(x: unknown, y: unknown, size: unknown = 4): number {
  const px = validateInteger(x, "Bayer x coordinate");
  const py = validateInteger(y, "Bayer y coordinate");
  const matrix = bayerMatrix(size);
  const n = matrix.length;
  const column = ((px % n) + n) % n;
  const row = ((py % n) + n) % n;
  const rank = matrix[row]?.[column] ?? 0;
  return (rank + 0.5) / (n * n);
}

/**
 * Applies ordered dithering: t_dither = clamp(t + s * (q - 0.5), 0, 1).
 * Zero strength reproduces the clamped base coordinate.
 */
export function bayerDither(
  t: unknown,
  strength: unknown,
  x: unknown,
  y: unknown,
  size: unknown = 4,
): number {
  if (!isFiniteNumber(t)) {
    throw new RangeError("Dither coordinate t must be a finite number");
  }
  const amount = validateUnit(strength, "Dither strength");
  if (amount === 0) {
    return clamp01(t);
  }
  const q = bayerThreshold(x, y, size);
  return clamp01(t + amount * (q - 0.5));
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return function next(): number {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const PERMUTATION_CACHE = new Map<number, readonly number[]>();

function permutationForSeed(seed: number): readonly number[] {
  const key = seed >>> 0;
  const cached = PERMUTATION_CACHE.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const random = mulberry32(key);
  const base = Array.from({ length: 256 }, (_, index) => index);
  for (let index = 255; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = base[index] ?? 0;
    base[index] = base[swap] ?? 0;
    base[swap] = current;
  }
  const doubled: number[] = new Array(512);
  for (let index = 0; index < 512; index += 1) {
    doubled[index] = base[index & 255] ?? 0;
  }
  const frozen = Object.freeze(doubled);
  PERMUTATION_CACHE.set(key, frozen);
  return frozen;
}

const GRAD3: readonly (readonly [number, number, number])[] = Object.freeze([
  Object.freeze([1, 1, 0] as const),
  Object.freeze([-1, 1, 0] as const),
  Object.freeze([1, -1, 0] as const),
  Object.freeze([-1, -1, 0] as const),
  Object.freeze([1, 0, 1] as const),
  Object.freeze([-1, 0, 1] as const),
  Object.freeze([1, 0, -1] as const),
  Object.freeze([-1, 0, -1] as const),
  Object.freeze([0, 1, 1] as const),
  Object.freeze([0, -1, 1] as const),
  Object.freeze([0, 1, -1] as const),
  Object.freeze([0, -1, -1] as const),
]);

function gradient(index: number): readonly [number, number, number] {
  return GRAD3[((index % 12) + 12) % 12] ?? GRAD3[0]!;
}

function dotGradient(
  g: readonly [number, number, number],
  x: number,
  y: number,
  z: number,
): number {
  return g[0] * x + g[1] * y + g[2] * z;
}

/**
 * Seeded 3D Simplex noise normalized to [-1, 1]. The permutation table is
 * shuffled deterministically from `seed`; the same seed and coordinates always
 * produce the same value.
 */
export function simplex3(x: unknown, y: unknown, z: unknown, seed: unknown): number {
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
    throw new RangeError("Simplex coordinates must be finite numbers");
  }
  const noiseSeed = validateInteger(seed, "Simplex seed");
  const perm = permutationForSeed(noiseSeed);

  const F3 = 1 / 3;
  const G3 = 1 / 6;
  const skew = (x + y + z) * F3;
  const i = Math.floor(x + skew);
  const j = Math.floor(y + skew);
  const k = Math.floor(z + skew);
  const unskew = (i + j + k) * G3;
  const x0 = x - (i - unskew);
  const y0 = y - (j - unskew);
  const z0 = z - (k - unskew);

  let i1 = 0;
  let j1 = 0;
  let k1 = 0;
  let i2 = 0;
  let j2 = 0;
  let k2 = 0;
  if (x0 >= y0) {
    if (y0 >= z0) {
      i1 = 1;
      i2 = 1;
      j2 = 1;
    } else if (x0 >= z0) {
      i1 = 1;
      i2 = 1;
      k2 = 1;
    } else {
      k1 = 1;
      i2 = 1;
      k2 = 1;
    }
  } else if (y0 < z0) {
    k1 = 1;
    j2 = 1;
    k2 = 1;
  } else if (x0 < z0) {
    j1 = 1;
    j2 = 1;
    k2 = 1;
  } else {
    j1 = 1;
    i2 = 1;
    j2 = 1;
  }

  const x1 = x0 - i1 + G3;
  const y1 = y0 - j1 + G3;
  const z1 = z0 - k1 + G3;
  const x2 = x0 - i2 + 2 * G3;
  const y2 = y0 - j2 + 2 * G3;
  const z2 = z0 - k2 + 2 * G3;

  const ii = i & 255;
  const jj = j & 255;
  const kk = k & 255;

  let contribution = 0;
  let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
  if (t0 > 0) {
    t0 *= t0;
    const index = perm[ii + (perm[jj + (perm[kk] ?? 0)] ?? 0)] ?? 0;
    contribution += t0 * t0 * dotGradient(gradient(index), x0, y0, z0);
  }
  let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
  if (t1 > 0) {
    t1 *= t1;
    const index =
      perm[ii + i1 + (perm[jj + j1 + (perm[kk + k1] ?? 0)] ?? 0)] ?? 0;
    contribution += t1 * t1 * dotGradient(gradient(index), x1, y1, z1);
  }
  let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
  if (t2 > 0) {
    t2 *= t2;
    const index =
      perm[ii + i2 + (perm[jj + j2 + (perm[kk + k2] ?? 0)] ?? 0)] ?? 0;
    contribution += t2 * t2 * dotGradient(gradient(index), x2, y2, z2);
  }
  const normalized = 32 * contribution;
  return normalized < -1 ? -1 : normalized > 1 ? 1 : normalized;
}

export interface SimplexDitherOptions {
  readonly frequency?: number;
  readonly seed?: number;
}

/**
 * Applies Simplex dithering: t_dither = clamp(t + strength * noise, 0, 1),
 * where noise = simplex3(x * frequency, y * frequency, z * frequency, seed).
 */
export function simplexDither(
  t: unknown,
  strength: unknown,
  x: unknown,
  y: unknown,
  z: unknown,
  options: SimplexDitherOptions = {},
): number {
  if (!isFiniteNumber(t)) {
    throw new RangeError("Dither coordinate t must be a finite number");
  }
  const amount = validateUnit(strength, "Dither strength");
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
    throw new RangeError("Dither coordinates must be finite numbers");
  }
  if (typeof options !== "object" || options === null) {
    throw new TypeError("Simplex dither options must be an object");
  }
  const frequency = options.frequency ?? DEFAULT_DITHER_SETTINGS.simplexFrequency;
  if (!isFiniteNumber(frequency) || frequency < 0) {
    throw new RangeError("Simplex frequency must be a finite non-negative number");
  }
  const seed = options.seed ?? 0;
  validateInteger(seed, "Simplex seed");
  if (amount === 0) {
    return clamp01(t);
  }
  const noise = simplex3(x * frequency, y * frequency, z * frequency, seed);
  return clamp01(t + amount * noise);
}

export type DitherGradientMode = "linear" | "radial" | "3d";

export interface DitheredGradientRequest {
  readonly stops: readonly string[];
  readonly bounds: {
    readonly min: { readonly x: number; readonly y: number; readonly z: number };
    readonly max: { readonly x: number; readonly y: number; readonly z: number };
  };
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly mode: DitherGradientMode;
  readonly strength: number;
  readonly seed?: number;
  readonly frequency?: number;
  readonly bayerSize?: number;
  readonly varianceWeight?: number;
}

export interface DitheredGradientSuccess extends ScoredCandidate {
  readonly ok: true;
  readonly mode: DitherGradientMode;
  readonly baseT: number;
  readonly ditheredT: number;
  readonly targetLab: Oklab;
  readonly targetVariance: number;
}

export interface DitheredGradientFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type DitheredGradientResult = DitheredGradientSuccess | DitheredGradientFailure;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readVector3(
  value: unknown,
  label: string,
): { readonly x: number; readonly y: number; readonly z: number } {
  if (!isPlainObject(value)) {
    throw new RangeError(`${label} must be an object with x, y and z`);
  }
  const x = value.x;
  const y = value.y;
  const z = value.z;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
    throw new RangeError(`${label} coordinates must be finite numbers`);
  }
  return { x, y, z };
}

function failure(code: string, message: string): DitheredGradientFailure {
  return Object.freeze({ ok: false as const, code, message });
}

function targetAtStops(
  stops: readonly { readonly oklab: Oklab; readonly variance: number }[],
  t: number,
): GradientTarget {
  const first = stops[0];
  const second = stops[1];
  if (first === undefined || second === undefined) {
    throw new RangeError("Gradient requires at least two stops");
  }
  if (stops.length === 2) {
    return evaluateGradientTarget(first, second, t);
  }
  const third = stops[2];
  if (third === undefined) {
    throw new RangeError("Gradient requires three stops");
  }
  if (t <= 0.5) {
    return evaluateGradientTarget(first, second, t * 2);
  }
  return evaluateGradientTarget(second, third, (t - 0.5) * 2);
}

/**
 * Selects one candidate for a position inside a dithered gradient.
 *
 * Base coordinate:
 * - linear: progress along the longest bounding-box axis;
 * - radial: distance from the box center normalized by the center-to-corner radius;
 * - 3d: projection onto the min-to-max bounding-box diagonal.
 *
 * Linear and radial modes use Bayer ordered dithering anchored at
 * (floor(x), floor(y)); 3d mode uses seeded 3D Simplex noise.
 */
export function selectDitheredGradientBlock(
  candidates: unknown,
  request: unknown,
): DitheredGradientResult {
  if (!Array.isArray(candidates)) {
    throw new TypeError("Dithered gradient candidates must be an array");
  }
  const list = candidates as readonly ColorCandidate[];
  if (!isPlainObject(request)) {
    return failure("invalid_request", "Dithered gradient request must be an object");
  }
  const mode = request.mode;
  if (mode !== "linear" && mode !== "radial" && mode !== "3d") {
    return failure("invalid_mode", "Dithered gradient mode must be linear, radial or 3d");
  }

  let bounds: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
  try {
    if (!isPlainObject(request.bounds)) {
      return failure("invalid_bounds", "Dithered gradient bounds must be an object");
    }
    const min = readVector3(request.bounds.min, "bounds.min");
    const max = readVector3(request.bounds.max, "bounds.max");
    if (max.x < min.x || max.y < min.y || max.z < min.z) {
      return failure("invalid_bounds", "Dithered gradient bounds max must not be below min");
    }
    bounds = { min, max };
  } catch (error) {
    return failure("invalid_bounds", error instanceof Error ? error.message : "Invalid bounds");
  }

  let position: { x: number; y: number; z: number };
  try {
    position = readVector3(request.position, "position");
  } catch (error) {
    return failure(
      "invalid_position",
      error instanceof Error ? error.message : "Invalid position",
    );
  }

  const rawStops = request.stops;
  if (
    !Array.isArray(rawStops) ||
    (rawStops.length !== 2 && rawStops.length !== 3) ||
    !rawStops.every((stop) => typeof stop === "string" && stop.length > 0)
  ) {
    return failure("invalid_stops", "Gradient requires two or three stop identifiers");
  }
  const byId = new Map<string, ColorCandidate>();
  for (const candidate of list) {
    if (!isPlainObject(candidate) || typeof candidate.id !== "string") {
      throw new TypeError("Dithered gradient candidates must have string ids");
    }
    if (!byId.has(candidate.id)) {
      byId.set(candidate.id, candidate);
    }
  }
  const stops: ColorCandidate[] = [];
  for (const stop of rawStops) {
    const candidate = byId.get(stop);
    if (candidate === undefined) {
      return failure(
        "stop_not_eligible",
        `Gradient stop ${stop} is not an eligible colour candidate`,
      );
    }
    stops.push(candidate);
  }

  const strength = request.strength;
  if (!isFiniteNumber(strength) || strength < 0 || strength > 1) {
    return failure("invalid_strength", "Dither strength must be a finite number in [0, 1]");
  }
  const seed = request.seed ?? 0;
  if (!isFiniteNumber(seed) || !Number.isInteger(seed)) {
    return failure("invalid_seed", "Dither seed must be a finite integer");
  }
  const frequency = request.frequency ?? DEFAULT_DITHER_SETTINGS.simplexFrequency;
  if (!isFiniteNumber(frequency) || frequency < 0) {
    return failure("invalid_frequency", "Dither frequency must be a finite non-negative number");
  }
  const bayerSize = request.bayerSize ?? DEFAULT_DITHER_SETTINGS.bayerSize;
  try {
    bayerMatrix(bayerSize);
  } catch {
    return failure("invalid_bayer_size", "Bayer size must be a power of two in [2, 64]");
  }
  const varianceWeight = request.varianceWeight ?? COLOR_WEIGHT_VARIANCE;
  if (!isFiniteNumber(varianceWeight) || varianceWeight < 0) {
    return failure(
      "invalid_variance_weight",
      "varianceWeight must be a finite non-negative number",
    );
  }

  const min = bounds.min;
  const max = bounds.max;
  let baseT: number;
  if (mode === "linear") {
    const extents: readonly [number, number, number] = [
      max.x - min.x,
      max.y - min.y,
      max.z - min.z,
    ];
    let axis = 0;
    if (extents[1]! > extents[axis]!) {
      axis = 1;
    }
    if (extents[2]! > extents[axis]!) {
      axis = 2;
    }
    const extent = extents[axis]!;
    const coordinate = axis === 0 ? position.x : axis === 1 ? position.y : position.z;
    const origin = axis === 0 ? min.x : axis === 1 ? min.y : min.z;
    baseT = extent <= 0 ? 0 : clamp01((coordinate - origin) / extent);
  } else if (mode === "radial") {
    const center = {
      x: (min.x + max.x) / 2,
      y: (min.y + max.y) / 2,
      z: (min.z + max.z) / 2,
    };
    const dx = (max.x - min.x) / 2;
    const dy = (max.y - min.y) / 2;
    const dz = (max.z - min.z) / 2;
    const radius = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const distance = Math.sqrt(
      (position.x - center.x) ** 2 +
        (position.y - center.y) ** 2 +
        (position.z - center.z) ** 2,
    );
    baseT = radius <= 0 ? 0 : clamp01(distance / radius);
  } else {
    const diagonal = {
      x: max.x - min.x,
      y: max.y - min.y,
      z: max.z - min.z,
    };
    const lengthSquared =
      diagonal.x * diagonal.x + diagonal.y * diagonal.y + diagonal.z * diagonal.z;
    if (lengthSquared <= 0) {
      baseT = 0;
    } else {
      const projection =
        (position.x - min.x) * diagonal.x +
        (position.y - min.y) * diagonal.y +
        (position.z - min.z) * diagonal.z;
      baseT = clamp01(projection / lengthSquared);
    }
  }

  let ditheredT: number;
  if (mode === "3d") {
    ditheredT = simplexDither(baseT, strength, position.x, position.y, position.z, {
      frequency,
      seed,
    });
  } else {
    ditheredT = bayerDither(
      baseT,
      strength,
      Math.floor(position.x),
      Math.floor(position.y),
      bayerSize,
    );
  }

  const stopPoints = stops.map((candidate) => ({
    oklab: candidate.color.oklab,
    variance: candidate.color.variance,
  }));
  const target = targetAtStops(stopPoints, ditheredT);
  const selected = selectNearestCandidate(list, target.oklab, target.variance, {
    varianceWeight,
  });
  if (selected === undefined) {
    return failure("no_eligible_candidate", "No eligible dithered gradient candidate exists");
  }
  return Object.freeze({
    ok: true as const,
    ...selected,
    mode,
    baseT,
    ditheredT,
    targetLab: Object.freeze([...target.oklab]) as Oklab,
    targetVariance: target.variance,
  });
}
