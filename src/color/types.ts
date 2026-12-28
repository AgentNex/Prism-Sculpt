/**
 * Pure colour contracts for PrismSculpt. No Minecraft imports are permitted in
 * this module or its siblings.
 *
 * Palette database entries hold verified colour measurements only. Runtime
 * block existence lives in the separate block registry.
 */

export type RgbUnit = readonly [number, number, number];
export type Rgb8 = readonly [number, number, number];
export type Oklab = readonly [number, number, number];

export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

export const PaletteFlags = Object.freeze({
  FULL_CUBE: 1 << 0,
  NO_GRAVITY: 1 << 1,
  NON_INTERACTIVE: 1 << 2,
  NO_LIGHT_EMISSION: 1 << 3,
  HAS_FAMILY_VARIANTS: 1 << 4,
} as const);

export type PaletteFlagName = keyof typeof PaletteFlags;

export const ALL_PALETTE_FLAGS =
  PaletteFlags.FULL_CUBE |
  PaletteFlags.NO_GRAVITY |
  PaletteFlags.NON_INTERACTIVE |
  PaletteFlags.NO_LIGHT_EMISSION |
  PaletteFlags.HAS_FAMILY_VARIANTS;

/**
 * Runtime palette schema required by the prompt. `lab` is Oklab (L, a, b).
 * `v` is normalized texture luminance standard deviation in [0, 1].
 */
export interface PaletteEntry {
  readonly id: string;
  readonly lab: readonly [number, number, number];
  readonly hsv: readonly [number, number, number];
  readonly v: number;
  readonly flags: number;
  readonly familyKey?: string;
  readonly stateKeys?: readonly string[];
}

export const PALETTE_SCHEMA_VERSION = "1" as const;

export const COLOR_WEIGHT_VARIANCE = 0.05 as const;

export const DEFAULT_AO_SETTINGS = Object.freeze({
  occlusionWeight: 0.18,
  ridgeWeight: 0.08,
  ridgeThreshold: 0.2,
  neighborRadius: 1,
} as const);

export const DEFAULT_DITHER_SETTINGS = Object.freeze({
  bayerSize: 4,
  simplexFrequency: 0.25,
} as const);
