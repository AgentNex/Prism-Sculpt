/**
 * sRGB transfer functions and 8-bit conversion helpers. All inputs are
 * normalized [0, 1] unless a function name explicitly says srgb8.
 */

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

export function clampChannel(value: number): number {
  return clamp01(value);
}

export function srgbToLinear(channel: number): number {
  const c = clamp01(channel);
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(channel: number): number {
  if (!Number.isFinite(channel)) {
    return 0;
  }
  const c = channel <= 0 ? 0 : channel >= 1 ? 1 : channel;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function srgb8ToUnit(rgb: readonly [number, number, number]): [number, number, number] {
  return [clamp01(rgb[0] / 255), clamp01(rgb[1] / 255), clamp01(rgb[2] / 255)];
}

export function unitToSrgb8(rgb: readonly [number, number, number]): [number, number, number] {
  const toByte = (value: number): number => Math.round(clamp01(value) * 255);
  return [toByte(rgb[0]), toByte(rgb[1]), toByte(rgb[2])];
}

export function formatSrgbHex(rgb8: readonly [number, number, number]): string {
  return (
    "#" +
    rgb8
      .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}
