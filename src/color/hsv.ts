/**
 * HSV conversion, hue wrap, saturation/value clamping, and the single
 * documented HSV/brightness/contrast transform:
 *
 * 1. Wrap hue in degrees, scale saturation, clamp S/V to [0, 1].
 * 2. Convert HSV to sRGB (unit channels).
 * 3. Contrast around 0.5: x_c = clamp((x - 0.5) * contrast + 0.5, 0, 1).
 * 4. Brightness offset: x_b = clamp(x_c + brightnessOffset, 0, 1).
 * 5. Convert to Oklab for candidate scoring.
 *
 * Neutral adjustment: hueDelta=0, saturationScale=1, brightnessOffset=0,
 * contrast=1.
 */
import { clamp01 } from "./srgb.js";
import { oklabToSrgb, srgbToOklab } from "./oklab.js";
import type { Hsv, Oklab, RgbUnit } from "./types.js";

export interface HsvAdjustment {
  readonly hueDelta: number;
  readonly saturationScale: number;
  readonly brightnessOffset: number;
  readonly contrast: number;
}

export const NEUTRAL_HSV_ADJUSTMENT: HsvAdjustment = Object.freeze({
  hueDelta: 0,
  saturationScale: 1,
  brightnessOffset: 0,
  contrast: 1,
});

export function wrapHue(hue: number): number {
  if (!Number.isFinite(hue)) {
    return 0;
  }
  const wrapped = ((hue % 360) + 360) % 360;
  // Avoid returning 360 for tiny negative values and -0 for exact multiples.
  if (wrapped === 0 || wrapped === 360) {
    return 0;
  }
  return wrapped;
}

export function clampSaturationValue(
  saturation: number,
  value: number,
): { readonly s: number; readonly v: number } {
  return { s: clamp01(saturation), v: clamp01(value) };
}

export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const red = clamp01(r);
  const green = clamp01(g);
  const blue = clamp01(b);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const value = max;
  const saturation = max === 0 ? 0 : delta / max;
  let hue = 0;
  if (delta !== 0) {
    if (max === red) {
      hue = ((green - blue) / delta) % 6;
    } else if (max === green) {
      hue = (blue - red) / delta + 2;
    } else {
      hue = (red - green) / delta + 4;
    }
    hue *= 60;
  }
  return Object.freeze({ h: wrapHue(hue), s: saturation, v: value });
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(v)) {
    return [0, 0, 0];
  }
  const hue = wrapHue(h);
  const clamped = clampSaturationValue(s, v);
  const saturation = clamped.s;
  const value = clamped.v;
  const c = value * saturation;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = value - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hue < 60) {
    rp = c;
    gp = x;
  } else if (hue < 120) {
    rp = x;
    gp = c;
  } else if (hue < 180) {
    gp = c;
    bp = x;
  } else if (hue < 240) {
    gp = x;
    bp = c;
  } else if (hue < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }
  return [clamp01(rp + m), clamp01(gp + m), clamp01(bp + m)];
}

function isFiniteHsv(value: unknown): value is Hsv {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const h = Reflect.get(value, "h");
  const s = Reflect.get(value, "s");
  const v = Reflect.get(value, "v");
  return (
    typeof h === "number" &&
    Number.isFinite(h) &&
    typeof s === "number" &&
    Number.isFinite(s) &&
    typeof v === "number" &&
    Number.isFinite(v)
  );
}

export function validateHsvAdjustment(value: unknown): value is HsvAdjustment {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const fields = ["hueDelta", "saturationScale", "brightnessOffset", "contrast"] as const;
  for (const field of fields) {
    const raw: unknown = Reflect.get(value, field);
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      return false;
    }
  }
  const contrast = Reflect.get(value, "contrast") as number;
  const saturationScale = Reflect.get(value, "saturationScale") as number;
  return contrast >= 0 && saturationScale >= 0;
}

export type HsvAdjustResult =
  | {
      readonly ok: true;
      readonly rgb: [number, number, number];
      readonly hsv: Hsv;
    }
  | { readonly ok: false; readonly code: "invalid_hsv" | "invalid_adjustment"; readonly message: string };

export function adjustHsv(input: unknown, adjustment: unknown): HsvAdjustResult {
  if (!isFiniteHsv(input)) {
    return Object.freeze({
      ok: false,
      code: "invalid_hsv",
      message: "HSV input must have finite h, s, and v values",
    });
  }
  if (!validateHsvAdjustment(adjustment)) {
    return Object.freeze({
      ok: false,
      code: "invalid_adjustment",
      message: "HSV adjustment requires finite hueDelta, saturationScale, brightnessOffset, and non-negative contrast",
    });
  }
  const h = wrapHue(input.h + adjustment.hueDelta);
  const clamped = clampSaturationValue(input.s * adjustment.saturationScale, input.v);
  const base = hsvToRgb(h, clamped.s, clamped.v);
  const transformed: [number, number, number] = [0, 0, 0];
  for (let index = 0; index < 3; index += 1) {
    const channel = base[index] ?? 0;
    const contrasted = clamp01((channel - 0.5) * adjustment.contrast + 0.5);
    transformed[index] = clamp01(contrasted + adjustment.brightnessOffset);
  }
  const rgb: [number, number, number] = [transformed[0], transformed[1], transformed[2]];
  return Object.freeze({
    ok: true,
    rgb,
    hsv: rgbToHsv(rgb[0], rgb[1], rgb[2]),
  });
}

export type TransformHsvResult =
  | {
      readonly ok: true;
      readonly rgb: RgbUnit;
      readonly hsv: Hsv;
      readonly oklab: Oklab;
    }
  | { readonly ok: false; readonly code: "invalid_hsv" | "invalid_adjustment"; readonly message: string };

export function transformHsvToOklab(input: unknown, adjustment: unknown): TransformHsvResult {
  const adjusted = adjustHsv(input, adjustment);
  if (!adjusted.ok) {
    return adjusted;
  }
  const rgb = adjusted.rgb;
  return Object.freeze({
    ok: true,
    rgb,
    hsv: adjusted.hsv,
    oklab: srgbToOklab(rgb),
  });
}

export function applyHsvAdjustmentToOklab(
  lab: Oklab,
  adjustment: unknown,
): TransformHsvResult {
  const hsv = hsvFromOklab(lab);
  return transformHsvToOklab(hsv, adjustment);
}

export function hsvFromOklab(lab: Oklab): Hsv {
  const rgb = oklabToSrgb(lab);
  return rgbToHsv(rgb[0], rgb[1], rgb[2]);
}
