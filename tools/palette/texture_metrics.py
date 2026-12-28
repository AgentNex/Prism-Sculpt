"""Deterministic texture metric extraction using the Python standard library.

Measurement method (documented in data/palette/SOURCES.md):
- Source subset: block models whose parent is `minecraft:block/cube_all` from
  the pinned MCBlockColors repository, mapped to canonical Bedrock identifiers
  by exact identifier or the documented alias table.
- Alpha handling: pixels with alpha >= 128 are included; others are ignored.
  If a texture has no included pixels it is rejected, never given a default.
- sRGB colour: per-channel arithmetic mean over included pixels, rounded to the
  nearest integer (half away from zero).
- Variance / roughness: population standard deviation of relative luminance
  computed from linearized sRGB channels using coefficients
  0.2126 R + 0.7152 G + 0.0722 B, normalized to [0, 1], rounded to 4 decimals
  (half away from zero). It is NOT a colour variance in Oklab.

No texture image files are copied into the add-on; only these derived
measurements are stored.
"""
from __future__ import annotations

import argparse
import json
import math
import struct
import zlib
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

STANDARD_SCHEMA_VERSION = "1"
ALPHA_THRESHOLD = 128
DEFAULT_PROVENANCE: dict[str, Any] = {
    "source": "MCBlockColors",
    "url": "https://github.com/hhhzzzsss/MCBlockColors",
    "version": "e8b3f57cdd012ada1344d20efce4c157602ecb83",
    "extractionDate": "2026-12-28",
    "license": "MIT",
    "usageNotes": (
        "MIT-licensed block colour dataset derived from Minecraft default block "
        "models/textures. Only compact derived colour and luminance-variance "
        "measurements are shipped; texture image files are not shipped. Minecraft "
        "is a trademark of Mojang Synergies AB; this project is not affiliated "
        "with or endorsed by Mojang or Microsoft."
    ),
}
MEASUREMENT_METHOD = (
    "Arithmetic mean sRGB per channel over pixels with alpha >= 128; variance is "
    "the population standard deviation of linearized-sRGB relative luminance "
    "(0.2126 R + 0.7152 G + 0.0722 B) over the same pixels, normalized to [0, 1]."
)


class TextureMetricError(ValueError):
    """Raised when a PNG or source measurement cannot be processed safely."""


def _round_half_up(value: float, places: int) -> float:
    quantum = Decimal(1).scaleb(-places)
    return float(Decimal(str(value)).quantize(quantum, rounding=ROUND_HALF_UP))


def _round_int_half_up(value: float) -> int:
    return int(Decimal(str(value)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def _unfilter_scanlines(raw: bytes, width: int, height: int, bpp: int) -> bytes:
    stride = width * bpp
    expected = (stride + 1) * height
    if len(raw) < expected:
        raise TextureMetricError("PNG image data is shorter than expected")
    out = bytearray(height * stride)
    previous = bytearray(stride)
    offset = 0
    for y in range(height):
        filter_type = raw[offset]
        offset += 1
        line = bytearray(raw[offset : offset + stride])
        offset += stride
        if filter_type == 1:
            for x in range(bpp, stride):
                line[x] = (line[x] + line[x - bpp]) & 0xFF
        elif filter_type == 2:
            for x in range(stride):
                line[x] = (line[x] + previous[x]) & 0xFF
        elif filter_type == 3:
            for x in range(stride):
                left = line[x - bpp] if x >= bpp else 0
                line[x] = (line[x] + ((left + previous[x]) >> 1)) & 0xFF
        elif filter_type == 4:
            for x in range(stride):
                left = line[x - bpp] if x >= bpp else 0
                up = previous[x]
                upper_left = previous[x - bpp] if x >= bpp else 0
                line[x] = (line[x] + _paeth(left, up, upper_left)) & 0xFF
        elif filter_type != 0:
            raise TextureMetricError(f"Unsupported PNG filter type {filter_type}")
        out[y * stride : (y + 1) * stride] = line
        previous = line
    return bytes(out)


def decode_png_rgba(png_bytes: bytes) -> tuple[int, int, list[tuple[int, int, int, int]]]:
    """Decode an 8-bit non-interlaced PNG (colour types 0, 2, 3, 4, 6)."""
    if not isinstance(png_bytes, (bytes, bytearray)) or png_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        raise TextureMetricError("Input is not a PNG file")
    offset = 8
    width = height = bit_depth = color_type = interlace = None
    palette: list[tuple[int, int, int]] = []
    transparency: bytes = b""
    idat = bytearray()
    while offset + 8 <= len(png_bytes):
        length, chunk_type = struct.unpack(">I4s", png_bytes[offset : offset + 8])
        offset += 8
        data = png_bytes[offset : offset + length]
        offset += length + 4  # skip CRC
        if chunk_type == b"IHDR":
            width, height, bit_depth, color_type, _compression, _filter, interlace = struct.unpack(
                ">IIBBBBB", data
            )
        elif chunk_type == b"PLTE":
            palette = [
                (data[i], data[i + 1], data[i + 2]) for i in range(0, len(data) - 2, 3)
            ]
        elif chunk_type == b"tRNS":
            transparency = bytes(data)
        elif chunk_type == b"IDAT":
            idat.extend(data)
        elif chunk_type == b"IEND":
            break
    if width is None or height is None or width <= 0 or height <= 0:
        raise TextureMetricError("PNG missing a valid IHDR chunk")
    if bit_depth != 8 or interlace != 0:
        raise TextureMetricError(
            f"Unsupported PNG format (bit depth {bit_depth}, interlace {interlace}); expected 8-bit non-interlaced"
        )
    channels_by_type = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    if color_type not in channels_by_type:
        raise TextureMetricError(f"Unsupported PNG colour type {color_type}")
    if color_type == 3 and not palette:
        raise TextureMetricError("Indexed PNG is missing a PLTE chunk")
    channels = channels_by_type[color_type]
    raw = _unfilter_scanlines(zlib.decompress(bytes(idat)), width, height, channels)
    pixels: list[tuple[int, int, int, int]] = []
    for index in range(width * height):
        base = index * channels
        if color_type == 6:
            r, g, b, a = raw[base : base + 4]
        elif color_type == 2:
            r, g, b = raw[base : base + 3]
            a = 255
        elif color_type == 0:
            r = g = b = raw[base]
            a = 255
        elif color_type == 4:
            r = g = b = raw[base]
            a = raw[base + 1]
        else:  # colour type 3
            palette_index = raw[base]
            if palette_index >= len(palette):
                raise TextureMetricError("Indexed PNG references a missing palette entry")
            r, g, b = palette[palette_index]
            a = transparency[palette_index] if palette_index < len(transparency) else 255
        pixels.append((r, g, b, a))
    return width, height, pixels


def _linearize(channel: int) -> float:
    value = channel / 255.0
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def compute_texture_metrics(png_bytes: bytes) -> dict[str, Any]:
    """Return average sRGB and normalized luminance stddev for one PNG."""
    width, height, pixels = decode_png_rgba(png_bytes)
    included = [pixel for pixel in pixels if pixel[3] >= ALPHA_THRESHOLD]
    if not included:
        raise TextureMetricError("Texture has no pixels with alpha >= 128")
    count = len(included)
    sum_r = sum(p[0] for p in included)
    sum_g = sum(p[1] for p in included)
    sum_b = sum(p[2] for p in included)
    avg_r = _round_int_half_up(sum_r / count)
    avg_g = _round_int_half_up(sum_g / count)
    avg_b = _round_int_half_up(sum_b / count)
    luminances: list[float] = []
    for r, g, b, _a in included:
        luminances.append(
            0.2126 * _linearize(r) + 0.7152 * _linearize(g) + 0.0722 * _linearize(b)
        )
    mean = sum(luminances) / count
    variance = sum((value - mean) ** 2 for value in luminances) / count
    stddev = math.sqrt(max(0.0, variance))
    return {
        "srgb": [avg_r, avg_g, avg_b],
        "variance": _round_half_up(min(1.0, max(0.0, stddev)), 4),
        "includedPixels": count,
        "totalPixels": width * height,
    }


def _canonical_bedrock_name(name: str, aliases: dict[str, str]) -> str:
    mapped = aliases.get(name, name)
    if mapped.startswith("minecraft:"):
        return mapped.lower()
    return "minecraft:" + mapped.lower()


def extract_mcblockcolors_measurements(
    source_dir: Path,
    *,
    aliases: dict[str, str] | None = None,
    version: str | None = None,
    extraction_date: str | None = None,
    license_note: str | None = None,
    known_bedrock_ids: set[str] | None = None,
) -> dict[str, Any]:
    """Rebuild the checked-in measurements from a local MCBlockColors checkout.

    The compiler never downloads anything; this helper is a reproducible
    development/audit tool run against a reviewed local checkout.
    """
    source_dir = Path(source_dir)
    models_dir = source_dir / "block_models"
    textures_dir = source_dir / "block_textures"
    if not models_dir.is_dir() or not textures_dir.is_dir():
        raise TextureMetricError("Source directory must contain block_models and block_textures")
    alias_table = aliases or {}
    substitutions = {
        "copper_block": "waxed_copper_block",
        "exposed_copper": "waxed_exposed_copper",
        "weathered_copper": "waxed_weathered_copper",
        "oxidized_copper": "waxed_oxidized_copper",
        "cut_copper": "waxed_cut_copper",
        "exposed_cut_copper": "waxed_exposed_cut_copper",
        "weathered_cut_copper": "waxed_weathered_cut_copper",
        "oxidized_cut_copper": "waxed_oxidized_cut_copper",
    }
    by_id: dict[str, dict[str, Any]] = {}
    texture_cache: dict[str, dict[str, Any]] = {}
    skipped_alias: list[str] = []
    for model_file in sorted(models_dir.glob("*.json")):
        model = json.loads(model_file.read_text(encoding="utf-8"))
        if model.get("parent") != "minecraft:block/cube_all":
            continue
        block_name = model_file.stem
        if "structure_block" in block_name:
            continue
        if block_name.endswith("_inventory"):
            block_name = block_name[: -len("_inventory")]
        if block_name.endswith("_on"):
            block_name = block_name[: -len("_on")]
        if block_name in substitutions:
            block_name = substitutions[block_name]
        texture = model.get("textures", {}).get("all")
        if not isinstance(texture, str) or not texture:
            continue
        if texture.startswith("minecraft:block/"):
            texture = texture[len("minecraft:block/") :]
        canonical = _canonical_bedrock_name(block_name, alias_table)
        if known_bedrock_ids is not None and canonical not in known_bedrock_ids:
            skipped_alias.append(canonical)
            continue
        if texture not in texture_cache:
            png_path = textures_dir / f"{texture}.png"
            if not png_path.is_file():
                raise TextureMetricError(f"Missing texture {png_path}")
            texture_cache[texture] = compute_texture_metrics(png_path.read_bytes())
        metrics = texture_cache[texture]
        # Multiple Java models can collapse to one Bedrock id (e.g. lit/unlit
        # redstone_lamp after _on stripping); keep the lexically first texture
        # deterministically and report identical duplicates as one entry.
        existing = by_id.get(canonical)
        if existing is not None:
            continue
        by_id[canonical] = {
            "id": canonical,
            "srgb": metrics["srgb"],
            "variance": metrics["variance"],
            "flags": 1,  # FULL_CUBE verified by the cube_all model filter.
            "texture": texture,
        }
    provenance = dict(DEFAULT_PROVENANCE)
    if version:
        provenance["version"] = version
    if extraction_date:
        provenance["extractionDate"] = extraction_date
    if license_note:
        provenance["license"] = license_note
    provenance["measurementMethod"] = MEASUREMENT_METHOD
    provenance["transformationParameters"] = {
        "sourceSubset": "block_models parent == minecraft:block/cube_all",
        "substitutions": substitutions,
        "bedrockAliases": alias_table,
        "alphaThreshold": ALPHA_THRESHOLD,
        "rounding": "sRGB half away from zero to integer; variance half away from zero to 4 decimals",
        "flags": "FULL_CUBE only, verified by cube_all model filter; no family/state/other flags invented",
    }
    records = [by_id[key] for key in sorted(by_id)]
    return {
        "schemaVersion": STANDARD_SCHEMA_VERSION,
        "provenance": provenance,
        "records": records,
        "skippedAliases": sorted(set(skipped_alias)),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Extract deterministic verified texture metrics")
    parser.add_argument("--source-dir", required=True, help="Local MCBlockColors checkout")
    parser.add_argument("--config", default="data/palette/config.json")
    parser.add_argument("--out", default="data/palette/source_measurements.json")
    parser.add_argument("--version", default=None)
    parser.add_argument("--extraction-date", default=None)
    args = parser.parse_args(argv)
    config = json.loads(Path(args.config).read_text(encoding="utf-8"))
    aliases = config.get("bedrockAliases", {})
    known_path = config.get("knownBedrockIdsFile")
    known: set[str] | None = None
    if known_path:
        known_data = json.loads(Path(known_path).read_text(encoding="utf-8"))
        known = set(known_data.get("ids", []))
    result = extract_mcblockcolors_measurements(
        Path(args.source_dir),
        aliases=aliases,
        version=args.version,
        extraction_date=args.extraction_date,
        known_bedrock_ids=known,
    )
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(
        json.dumps(result, indent=2, sort_keys=False) + "\n", encoding="utf-8"
    )
    print(f"Wrote {len(result['records'])} verified records to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
