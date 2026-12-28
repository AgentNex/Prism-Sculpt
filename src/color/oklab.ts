/**
 * Standard Oklab conversion for linear sRGB (Björn Ottosson's published
 * transform), plus 8-bit sRGB helpers and distance. Pure functions only.
 */
import { linearToSrgb, srgb8ToUnit, srgbToLinear, unitToSrgb8 } from "./srgb.js";
import type { Oklab, Rgb8, RgbUnit } from "./types.js";

export function srgbToOklab(rgb: RgbUnit): [number, number, number] {
  const r = srgbToLinear(rgb[0]);
  const g = srgbToLinear(rgb[1]);
  const b = srgbToLinear(rgb[2]);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabToSrgb(lab: Oklab): [number, number, number] {
  const L = lab[0];
  const a = lab[1];
  const b = lab[2];

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(bl)];
}

export function srgb8ToOklab(rgb: Rgb8): [number, number, number] {
  return srgbToOklab(srgb8ToUnit(rgb));
}

export function oklabToSrgb8(lab: Oklab): [number, number, number] {
  return unitToSrgb8(oklabToSrgb(lab));
}

export function oklabDistance(left: Oklab, right: Oklab): number {
  const dL = left[0] - right[0];
  const da = left[1] - right[1];
  const db = left[2] - right[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

export function lerpOklab(start: Oklab, end: Oklab, t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    start[0] + (end[0] - start[0]) * clamped,
    start[1] + (end[1] - start[1]) * clamped,
    start[2] + (end[2] - start[2]) * clamped,
  ];
}
