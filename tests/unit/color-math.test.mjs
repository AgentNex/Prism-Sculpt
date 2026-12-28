import test from "node:test";
import assert from "node:assert/strict";

import {
  clamp01,
  srgbToLinear,
  linearToSrgb,
  srgb8ToUnit,
  unitToSrgb8,
} from "../../build/test/color/srgb.js";
import {
  srgbToOklab,
  srgb8ToOklab,
  oklabToSrgb,
  oklabToSrgb8,
  oklabDistance,
} from "../../build/test/color/oklab.js";
import {
  rgbToHsv,
  hsvToRgb,
  wrapHue,
  clampSaturationValue,
  adjustHsv,
  transformHsvToOklab,
  NEUTRAL_HSV_ADJUSTMENT,
} from "../../build/test/color/hsv.js";
import { PaletteFlags } from "../../build/test/color/types.js";

function assertClose(actual, expected, tolerance, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label ?? "value"}: expected ${expected} +/- ${tolerance}, got ${actual}`,
  );
}

function assertTupleClose(actual, expected, tolerance, label) {
  assert.equal(actual.length, 3, `${label} must be a 3-tuple`);
  for (let i = 0; i < 3; i += 1) {
    assertClose(actual[i], expected[i], tolerance, `${label}[${i}]`);
  }
}

test("sRGB transfer functions linearize and round-trip within tolerance", () => {
  assertClose(srgbToLinear(0), 0, 1e-12, "linear 0");
  assertClose(srgbToLinear(1), 1, 1e-12, "linear 1");
  assertClose(srgbToLinear(0.04045), 0.04045 / 12.92, 1e-12, "linear threshold");
  const probes = [0, 0.02, 0.04, 0.04045, 0.1, 0.25, 0.5, 0.75, 0.99, 1];
  for (const value of probes) {
    assertClose(linearToSrgb(srgbToLinear(value)), value, 1e-6, `roundtrip ${value}`);
  }
  assert.deepEqual(srgb8ToUnit([255, 0, 128]), [1, 0, 128 / 255]);
  assert.deepEqual(unitToSrgb8([1, 0, 128 / 255]), [255, 0, 128]);
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(2), 1);
});

test("Oklab matches published reference vectors and sRGB round-trips within tolerance", () => {
  assertTupleClose(srgbToOklab([1, 1, 1]), [1, 0, 0], 1e-3, "white");
  assertTupleClose(srgbToOklab([0, 0, 0]), [0, 0, 0], 1e-9, "black");
  assertTupleClose(
    srgbToOklab([1, 0, 0]),
    [0.6279553606, 0.2248630611, 0.1258462985],
    1e-3,
    "red",
  );
  assertTupleClose(
    srgbToOklab([0, 1, 0]),
    [0.8664396115, -0.2338875742, 0.1794984799],
    1e-3,
    "green",
  );
  assertTupleClose(
    srgbToOklab([0, 0, 1]),
    [0.4520137184, -0.0324574961, -0.3115281477],
    1e-3,
    "blue",
  );

  const probes = [
    [0, 0, 0],
    [255, 255, 255],
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [13, 127, 201],
    [229, 174, 64],
    [90, 45, 155],
  ];
  for (const rgb of probes) {
    const lab = srgb8ToOklab(rgb);
    const back = oklabToSrgb8(lab);
    for (let i = 0; i < 3; i += 1) {
      assert.ok(
        Math.abs(back[i] - rgb[i]) <= 1.2,
        `sRGB round-trip ${rgb} -> ${back} channel ${i}`,
      );
    }
  }
  const unitBack = oklabToSrgb(srgbToOklab([0.2, 0.6, 0.9]));
  assertTupleClose(unitBack, [0.2, 0.6, 0.9], 1e-4, "unit round-trip");

  const a = srgbToOklab([1, 0, 0]);
  const b = srgbToOklab([0, 1, 0]);
  assertClose(oklabDistance(a, b), oklabDistance(b, a), 1e-12, "distance symmetry");
  assertClose(oklabDistance(a, a), 0, 1e-12, "distance identity");
});

test("HSV conversion wraps hue at negative and over-360 values and clamps saturation/value", () => {
  assert.equal(wrapHue(-30), 330);
  assert.equal(wrapHue(390), 30);
  assert.equal(wrapHue(720), 0);
  assert.equal(wrapHue(-720), 0);
  assert.ok(wrapHue(-0.0001) >= 0 && wrapHue(-0.0001) < 360);

  assert.deepEqual(clampSaturationValue(1.7, -0.4), { s: 1, v: 0 });
  assert.deepEqual(clampSaturationValue(-2, 2), { s: 0, v: 1 });

  const red = rgbToHsv(1, 0, 0);
  assertClose(red.h, 0, 1e-9, "red hue");
  assertClose(red.s, 1, 1e-9, "red saturation");
  assertClose(red.v, 1, 1e-9, "red value");

  const rgb = hsvToRgb(-120, 1, 1);
  assertTupleClose(rgb, [0, 0, 1], 1e-6, "negative hue wraps to blue");
  const rgb2 = hsvToRgb(480, 1, 1);
  assertTupleClose(rgb2, [0, 1, 0], 1e-6, "over-360 hue wraps to green");
  const clamped = hsvToRgb(0, 5, -1);
  assertTupleClose(clamped, [0, 0, 0], 1e-12, "clamped saturation/value");
  assert.deepEqual(hsvToRgb(Number.NaN, 1, 1), [0, 0, 0]);
});

test("neutral brightness/contrast and HSV adjustment leave input unchanged within tolerance", () => {
  assert.deepEqual(NEUTRAL_HSV_ADJUSTMENT, {
    hueDelta: 0,
    saturationScale: 1,
    brightnessOffset: 0,
    contrast: 1,
  });

  const probes = [
    [0, 0, 0],
    [255, 255, 255],
    [200, 100, 50],
    [30, 140, 220],
    [128, 128, 128],
  ];
  for (const rgb of probes) {
    const hsv = rgbToHsv(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    const result = adjustHsv(hsv, NEUTRAL_HSV_ADJUSTMENT);
    assert.equal(result.ok, true);
    assertTupleClose(result.rgb, [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255], 1e-6, `neutral ${rgb}`);
    assertTupleClose(result.hsv ? [result.hsv.h, result.hsv.s, result.hsv.v] : [], [hsv.h, hsv.s, hsv.v], 1e-6, `neutral hsv ${rgb}`);
  }

  // Contrast around 0.5 then brightness offset, documented order.
  const adjusted = adjustHsv({ h: 0, s: 1, v: 1 }, {
    hueDelta: -120,
    saturationScale: 1,
    brightnessOffset: 0.1,
    contrast: 1.2,
  });
  assert.equal(adjusted.ok, true);
  assertTupleClose(adjusted.rgb, [0.1, 0.1, 1], 1e-6, "hue wrap + contrast + brightness");
});

test("adjustHsv rejects malformed values and transformed Oklab matches sRGB conversion", () => {
  for (const bad of [
    { h: Number.NaN, s: 1, v: 1 },
    { h: 0, s: Number.POSITIVE_INFINITY, v: 1 },
    { h: 0, s: 1, v: "1" },
  ]) {
    const result = adjustHsv(bad, NEUTRAL_HSV_ADJUSTMENT);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_hsv");
  }
  for (const bad of [
    { hueDelta: Number.NaN, saturationScale: 1, brightnessOffset: 0, contrast: 1 },
    { hueDelta: 0, saturationScale: Infinity, brightnessOffset: 0, contrast: 1 },
    { hueDelta: 0, saturationScale: 1, brightnessOffset: 0, contrast: -1 },
  ]) {
    const result = adjustHsv({ h: 0, s: 1, v: 1 }, bad);
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_adjustment");
  }

  const transformed = transformHsvToOklab({ h: 210, s: 0.7, v: 0.6 }, {
    hueDelta: 25,
    saturationScale: 0.9,
    brightnessOffset: -0.05,
    contrast: 1.1,
  });
  assert.equal(transformed.ok, true);
  const direct = srgbToOklab(transformed.rgb);
  assertTupleClose(transformed.oklab, direct, 1e-12, "oklab consistency");
});

test("PaletteFlags exposes the documented stable bitmask", () => {
  assert.equal(PaletteFlags.FULL_CUBE, 1 << 0);
  assert.equal(PaletteFlags.NO_GRAVITY, 1 << 1);
  assert.equal(PaletteFlags.NON_INTERACTIVE, 1 << 2);
  assert.equal(PaletteFlags.NO_LIGHT_EMISSION, 1 << 3);
  assert.equal(PaletteFlags.HAS_FAMILY_VARIANTS, 1 << 4);
  assert.ok(Object.isFrozen(PaletteFlags));
});
