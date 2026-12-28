"""Deterministic verified palette compiler (Python 3 standard library only).

Reads the checked-in derived measurements (data/palette/source_measurements.json),
validates schema/provenance/ranges, merges explicit verified overrides, converts
sRGB to HSV and Oklab, rounds deterministically, and emits:
- src/color/palette_db.js  (runtime immutable verified colour database)
- src/color/palette_db.d.ts
- data/palette/palette-report.json (metrics/provenance/hash report)

This module performs no network access. It never invents measurements to reach
the 500+ entry target; a shortfall is reported explicitly.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

SCHEMA_VERSION = "1"
ALL_PALETTE_FLAGS = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4)
CANONICAL_ID_RE = re.compile(r"^[a-z0-9_.-]+:[a-z0-9_.-]+$")
REQUIRED_PROVENANCE_FIELDS = (
    "source",
    "url",
    "version",
    "extractionDate",
    "license",
    "usageNotes",
    "measurementMethod",
)
REQUIRED_OVERRIDE_PROVENANCE_FIELDS = ("source", "version", "license", "measurementMethod")


class PaletteFlags:
    FULL_CUBE = 1 << 0
    NO_GRAVITY = 1 << 1
    NON_INTERACTIVE = 1 << 2
    NO_LIGHT_EMISSION = 1 << 3
    HAS_FAMILY_VARIANTS = 1 << 4


class PaletteCompileError(ValueError):
    """Raised when palette source/config/overrides fail validation."""


def _round_half_up(value: float, places: int) -> float:
    quantum = Decimal(1).scaleb(-places)
    result = float(Decimal(repr(value)).quantize(quantum, rounding=ROUND_HALF_UP))
    # Normalize negative zero for deterministic serialization.
    return 0.0 if result == 0 else result


def srgb_to_hsv(r: int, g: int, b: int) -> tuple[float, float, float]:
    red, green, blue = r / 255.0, g / 255.0, b / 255.0
    mx = max(red, green, blue)
    mn = min(red, green, blue)
    delta = mx - mn
    value = mx
    saturation = 0.0 if mx == 0 else delta / mx
    if delta == 0:
        hue = 0.0
    elif mx == red:
        hue = ((green - blue) / delta) % 6
    elif mx == green:
        hue = (blue - red) / delta + 2
    else:
        hue = (red - green) / delta + 4
    hue *= 60.0
    hue = ((hue % 360) + 360) % 360
    if hue == 0:
        hue = 0.0
    return hue, saturation, value


def hsv_to_srgb8(hue: float, saturation: float, value: float) -> tuple[int, int, int]:
    h = ((hue % 360.0) + 360.0) % 360.0
    s = min(1.0, max(0.0, saturation))
    v = min(1.0, max(0.0, value))
    c = v * s
    x = c * (1.0 - abs(((h / 60.0) % 2.0) - 1.0))
    m = v - c
    if h < 60.0:
        rp, gp, bp = c, x, 0.0
    elif h < 120.0:
        rp, gp, bp = x, c, 0.0
    elif h < 180.0:
        rp, gp, bp = 0.0, c, x
    elif h < 240.0:
        rp, gp, bp = 0.0, x, c
    elif h < 300.0:
        rp, gp, bp = x, 0.0, c
    else:
        rp, gp, bp = c, 0.0, x

    def _byte(channel: float) -> int:
        return int(Decimal(repr((channel + m) * 255.0)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))

    return _byte(rp), _byte(gp), _byte(bp)


def _linearize(channel: int) -> float:
    value = channel / 255.0
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def srgb_to_oklab(r: int, g: int, b: int) -> tuple[float, float, float]:
    red, green, blue = _linearize(r), _linearize(g), _linearize(b)
    l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue
    m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue
    s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue
    l_ = math.copysign(abs(l) ** (1.0 / 3.0), l)
    m_ = math.copysign(abs(m) ** (1.0 / 3.0), m)
    s_ = math.copysign(abs(s) ** (1.0 / 3.0), s)
    return (
        0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
        1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
        0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
    )


def _load_json(path: Path, label: str) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise PaletteCompileError(f"{label} is missing: {path}") from exc
    except json.JSONDecodeError as exc:
        raise PaletteCompileError(f"{label} is not valid JSON: {exc}") from exc


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_provenance(provenance: Any, *, override: bool = False) -> None:
    if not isinstance(provenance, dict):
        raise PaletteCompileError("provenance must be an object")
    required = (
        REQUIRED_OVERRIDE_PROVENANCE_FIELDS if override else REQUIRED_PROVENANCE_FIELDS
    )
    for field in required:
        value = provenance.get(field)
        if not isinstance(value, str) or not value.strip():
            raise PaletteCompileError(f"provenance is missing required field {field!r}")
    if not override:
        transformation_parameters = provenance.get("transformationParameters")
        if not isinstance(transformation_parameters, dict):
            raise PaletteCompileError("provenance transformationParameters must be an object")
        if "/" not in provenance["url"] and not provenance["url"].startswith("local:"):
            raise PaletteCompileError("provenance url must be a URL or local: identifier")


def validate_record(record: Any, *, label: str, override: bool = False) -> None:
    if not isinstance(record, dict):
        raise PaletteCompileError(f"{label} must be an object")
    record_id = record.get("id")
    if not isinstance(record_id, str) or not CANONICAL_ID_RE.match(record_id):
        raise PaletteCompileError(f"{label} id must be a canonical lowercase namespace:path identifier")
    srgb = record.get("srgb")
    if (
        not isinstance(srgb, list)
        or len(srgb) != 3
        or not all(_is_int(channel) and 0 <= channel <= 255 for channel in srgb)
    ):
        raise PaletteCompileError(f"{label} {record_id} srgb must be three integers in [0, 255]")
    variance = record.get("variance")
    if not _is_number(variance) or variance < 0 or variance > 1:
        raise PaletteCompileError(f"{label} {record_id} variance must be a number in [0, 1]")
    flags = record.get("flags")
    if not _is_int(flags) or flags < 0 or flags > ALL_PALETTE_FLAGS:
        raise PaletteCompileError(
            f"{label} {record_id} flags must be a bitmask within the documented PaletteFlags range"
        )
    if "familyKey" in record:
        family = record["familyKey"]
        if not isinstance(family, str) or not family.strip():
            raise PaletteCompileError(f"{label} {record_id} familyKey must be a non-empty string")
    if "stateKeys" in record:
        state_keys = record["stateKeys"]
        if (
            not isinstance(state_keys, list)
            or not state_keys
            or not all(isinstance(key, str) and key.strip() for key in state_keys)
        ):
            raise PaletteCompileError(f"{label} {record_id} stateKeys must be a non-empty string array")
    if override:
        validate_provenance(record.get("provenance"), override=True)


def validate_source_document(document: Any) -> None:
    if not isinstance(document, dict):
        raise PaletteCompileError("source measurements document must be an object")
    if document.get("schemaVersion") != SCHEMA_VERSION:
        raise PaletteCompileError(
            f"unsupported palette schemaVersion {document.get('schemaVersion')!r}; expected {SCHEMA_VERSION!r}"
        )
    validate_provenance(document.get("provenance"))
    records = document.get("records")
    if not isinstance(records, list) or not records:
        raise PaletteCompileError("source measurements must contain a non-empty records array")
    seen: set[str] = set()
    for index, record in enumerate(records):
        validate_record(record, label=f"source record[{index}]")
        record_id = record["id"]
        if record_id in seen:
            raise PaletteCompileError(f"Duplicate source record id {record_id}")
        seen.add(record_id)


def validate_overrides_document(document: Any) -> None:
    if not isinstance(document, dict):
        raise PaletteCompileError("overrides document must be an object")
    if document.get("schemaVersion") != SCHEMA_VERSION:
        raise PaletteCompileError(
            f"unsupported overrides schemaVersion {document.get('schemaVersion')!r}; expected {SCHEMA_VERSION!r}"
        )
    records = document.get("records")
    if not isinstance(records, list):
        raise PaletteCompileError("overrides records must be an array")
    seen: set[str] = set()
    for index, record in enumerate(records):
        validate_record(record, label=f"override record[{index}]", override=True)
        record_id = record["id"]
        if record_id in seen:
            raise PaletteCompileError(f"Duplicate override record id {record_id}")
        seen.add(record_id)


def _rounding_config(config: dict[str, Any]) -> dict[str, int]:
    rounding = config.get("rounding", {})
    if not isinstance(rounding, dict):
        raise PaletteCompileError("config rounding must be an object")
    result = {
        "labDecimals": rounding.get("labDecimals", 6),
        "hsvDecimals": rounding.get("hsvDecimals", 4),
        "varianceDecimals": rounding.get("varianceDecimals", 4),
    }
    for name, value in result.items():
        if not _is_int(value) or value < 0 or value > 8:
            raise PaletteCompileError(f"config rounding.{name} must be an integer in [0, 8]")
    return result


def build_entries(
    source_document: dict[str, Any],
    overrides_document: dict[str, Any] | None,
    config: dict[str, Any],
) -> list[dict[str, Any]]:
    rounding = _rounding_config(config)
    merged: dict[str, dict[str, Any]] = {}
    for record in source_document["records"]:
        merged[record["id"]] = record
    if overrides_document is not None:
        for record in overrides_document["records"]:
            merged[record["id"]] = record

    entries: list[dict[str, Any]] = []
    for record_id in sorted(merged):
        record = merged[record_id]
        r, g, b = record["srgb"]
        hue, saturation, value = srgb_to_hsv(r, g, b)
        lab = srgb_to_oklab(r, g, b)
        rounded_hue = _round_half_up(hue, rounding["hsvDecimals"])
        if rounded_hue >= 360:
            rounded_hue = 0.0
        entry: dict[str, Any] = {
            "id": record_id,
            "lab": [
                _round_half_up(lab[0], rounding["labDecimals"]),
                _round_half_up(lab[1], rounding["labDecimals"]),
                _round_half_up(lab[2], rounding["labDecimals"]),
            ],
            "hsv": [
                rounded_hue,
                _round_half_up(saturation, rounding["hsvDecimals"]),
                _round_half_up(value, rounding["hsvDecimals"]),
            ],
            "v": _round_half_up(float(record["variance"]), rounding["varianceDecimals"]),
            "flags": record["flags"],
        }
        if "familyKey" in record:
            entry["familyKey"] = record["familyKey"]
        if "stateKeys" in record:
            entry["stateKeys"] = list(record["stateKeys"])
        _validate_compiled_entry(entry, expected_srgb=(r, g, b))
        entries.append(entry)
    return entries


def _validate_compiled_entry(
    entry: dict[str, Any], *, expected_srgb: tuple[int, int, int]
) -> None:
    label = f"compiled entry {entry.get('id')!r}"
    lab = entry.get("lab")
    if (
        not isinstance(lab, list)
        or len(lab) != 3
        or not all(_is_number(v) and math.isfinite(v) for v in lab)
        or not (0.0 <= lab[0] <= 1.0)
        or abs(lab[1]) > 1.0
        or abs(lab[2]) > 1.0
    ):
        raise PaletteCompileError(f"{label} has invalid Oklab coordinates")
    hsv = entry.get("hsv")
    if (
        not isinstance(hsv, list)
        or len(hsv) != 3
        or not all(_is_number(v) and math.isfinite(v) for v in hsv)
        or not (0.0 <= hsv[0] < 360.0)
        or not (0.0 <= hsv[1] <= 1.0)
        or not (0.0 <= hsv[2] <= 1.0)
    ):
        raise PaletteCompileError(f"{label} has invalid HSV coordinates")
    variance = entry.get("v")
    if not _is_number(variance) or not (0.0 <= variance <= 1.0):
        raise PaletteCompileError(f"{label} has invalid variance")
    flags = entry.get("flags")
    if not _is_int(flags) or flags < 0 or flags > ALL_PALETTE_FLAGS:
        raise PaletteCompileError(f"{label} has invalid flags")
    reconstructed = hsv_to_srgb8(hsv[0], hsv[1], hsv[2])
    if reconstructed != expected_srgb:
        raise PaletteCompileError(
            f"{label} HSV coordinates do not round-trip to the verified sRGB measurement "
            f"(expected {expected_srgb}, got {reconstructed})"
        )


def _canonical_entries_bytes(entries: list[dict[str, Any]]) -> bytes:
    return json.dumps(entries, sort_keys=True, separators=(",", ":")).encode("utf-8")


def _flag_counts(entries: list[dict[str, Any]]) -> dict[str, int]:
    names = {
        "fullCube": PaletteFlags.FULL_CUBE,
        "noGravity": PaletteFlags.NO_GRAVITY,
        "nonInteractive": PaletteFlags.NON_INTERACTIVE,
        "noLightEmission": PaletteFlags.NO_LIGHT_EMISSION,
        "hasFamilyVariants": PaletteFlags.HAS_FAMILY_VARIANTS,
    }
    return {
        name: sum(1 for entry in entries if entry["flags"] & mask)
        for name, mask in names.items()
    }


def _canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def render_palette_js(
    entries: list[dict[str, Any]],
    metadata: dict[str, Any],
    entries_sha256: str,
) -> str:
    lines = [
        "/* AUTO-GENERATED by tools/palette/compile_palette.py — do not edit by hand. */",
        "/* Immutable verified colour database only; runtime block existence lives in the separate block registry. */",
        f'export const PALETTE_SCHEMA_VERSION = "{SCHEMA_VERSION}";',
        f'export const PALETTE_OUTPUT_SHA256 = "{entries_sha256}";',
        "function __deepFreeze(value) {",
        '  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {',
        "    for (const key of Object.keys(value)) { __deepFreeze(value[key]); }",
        "    Object.freeze(value);",
        "  }",
        "  return value;",
        "}",
        "export const PALETTE_METADATA = __deepFreeze(" + _canonical_json(metadata) + ");",
        "export const PALETTE_ENTRIES = __deepFreeze([",
    ]
    for entry in entries:
        lines.append("  " + _canonical_json(entry) + ",")
    lines.append("]);")
    lines.append("")
    return "\n".join(lines)


def render_declaration() -> str:
    return """/* AUTO-GENERATED by tools/palette/compile_palette.py — do not edit by hand. */
export declare const PALETTE_SCHEMA_VERSION: "1";
export declare const PALETTE_OUTPUT_SHA256: string;
export interface PaletteMetadata {
  readonly schemaVersion: string;
  readonly entryCount: number;
  readonly targetEntries: number;
  readonly shortfall: number;
  readonly shortfallReason: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly sourceVersion: string;
  readonly extractionDate: string;
  readonly license: string;
  readonly usageNotes: string;
  readonly measurementMethod: string;
  readonly transformationParameters: Readonly<Record<string, unknown>>;
  readonly flags: Readonly<Record<string, number>>;
}
export declare const PALETTE_METADATA: PaletteMetadata;
export interface GeneratedPaletteEntry {
  readonly id: string;
  readonly lab: readonly [number, number, number];
  readonly hsv: readonly [number, number, number];
  readonly v: number;
  readonly flags: number;
  readonly familyKey?: string;
  readonly stateKeys?: readonly string[];
}
export declare const PALETTE_ENTRIES: readonly GeneratedPaletteEntry[];
"""


def compile_palette(
    root: str | Path = ".",
    config_path: str | Path | None = None,
) -> dict[str, Any]:
    root_path = Path(root)
    cfg_path = Path(config_path) if config_path is not None else root_path / "data" / "palette" / "config.json"
    if not cfg_path.is_absolute():
        cfg_path = root_path / cfg_path
    config = _load_json(cfg_path, "palette config")
    if not isinstance(config, dict) or config.get("schemaVersion") != SCHEMA_VERSION:
        raise PaletteCompileError(f"palette config schemaVersion must be {SCHEMA_VERSION!r}")
    for key in ("sourceMeasurements", "output", "declaration", "report"):
        if not isinstance(config.get(key), str) or not config[key]:
            raise PaletteCompileError(f"palette config must define {key}")
    target_entries = config.get("targetEntries", 500)
    if not _is_int(target_entries) or target_entries < 0:
        raise PaletteCompileError("palette config targetEntries must be a non-negative integer")

    source_path = root_path / config["sourceMeasurements"]
    source_document = _load_json(source_path, "source measurements")
    validate_source_document(source_document)

    overrides_document = None
    overrides_path_value = config.get("overrides")
    if isinstance(overrides_path_value, str) and overrides_path_value:
        overrides_path = root_path / overrides_path_value
        if overrides_path.exists():
            overrides_document = _load_json(overrides_path, "palette overrides")
            validate_overrides_document(overrides_document)
        else:
            raise PaletteCompileError(f"palette overrides file is missing: {overrides_path}")

    entries = build_entries(source_document, overrides_document, config)
    entries_bytes = _canonical_entries_bytes(entries)
    entries_sha256 = hashlib.sha256(entries_bytes).hexdigest()
    provenance = source_document["provenance"]
    entry_count = len(entries)
    shortfall = max(0, target_entries - entry_count)
    if shortfall > 0:
        shortfall_reason = (
            f"Verified source supports {entry_count} entries, {shortfall} below the {target_entries}-entry "
            "goal; no entries or measurements were fabricated. Only full-cube block models with a "
            "verified derived colour/luminance-variance measurement and canonical Bedrock identifier "
            "that could be verified were included."
        )
    else:
        shortfall_reason = "Verified entry count meets the configured target."

    metadata = {
        "schemaVersion": SCHEMA_VERSION,
        "entryCount": entry_count,
        "targetEntries": target_entries,
        "shortfall": shortfall,
        "shortfallReason": shortfall_reason,
        "source": provenance["source"],
        "sourceUrl": provenance["url"],
        "sourceVersion": provenance["version"],
        "extractionDate": provenance["extractionDate"],
        "license": provenance["license"],
        "usageNotes": provenance["usageNotes"],
        "measurementMethod": provenance["measurementMethod"],
        "transformationParameters": provenance["transformationParameters"],
        "flags": _flag_counts(entries),
    }
    js_text = render_palette_js(entries, metadata, entries_sha256)
    js_bytes = js_text.encode("utf-8")
    file_sha256 = hashlib.sha256(js_bytes).hexdigest()

    output_path = root_path / config["output"]
    declaration_path = root_path / config["declaration"]
    report_path = root_path / config["report"]
    for path in (output_path, declaration_path, report_path):
        path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(js_bytes)
    declaration_path.write_text(render_declaration(), encoding="utf-8")

    report = {
        "schemaVersion": SCHEMA_VERSION,
        "entryCount": entry_count,
        "targetEntries": target_entries,
        "shortfall": shortfall,
        "shortfallReason": shortfall_reason,
        "provenance": provenance,
        "flags": metadata["flags"],
        "entriesSha256": entries_sha256,
        "fileSha256": file_sha256,
        "fileBytes": len(js_bytes),
        "output": config["output"],
        "schemaValidationPassed": True,
        "entries": entries,
    }
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Compile verified palette_db.js deterministically")
    parser.add_argument("--root", default=".")
    parser.add_argument("--config", default=None)
    parser.add_argument("--check", action="store_true", help="Fail if outputs differ from current files")
    args = parser.parse_args(argv)
    try:
        if args.check:
            root = Path(args.root)
            cfg_path = Path(args.config) if args.config else root / "data" / "palette" / "config.json"
            config = _load_json(cfg_path, "palette config")
            output_path = root / config["output"]
            report_path = root / config["report"]
            previous_output = output_path.read_bytes() if output_path.exists() else b""
            previous_report = report_path.read_bytes() if report_path.exists() else b""
            report = compile_palette(root, args.config)
            current_output = output_path.read_bytes()
            current_report = report_path.read_bytes()
            if current_output != previous_output or current_report != previous_report:
                raise PaletteCompileError("palette outputs changed; commit regenerated outputs")
        else:
            report = compile_palette(args.root, args.config)
    except PaletteCompileError as exc:
        print(f"Palette compilation failed: {exc}")
        return 1
    print(
        f"Palette: {report['entryCount']} verified entries (target {report['targetEntries']}, "
        f"shortfall {report['shortfall']}) entriesSha256={report['entriesSha256']} "
        f"fileSha256={report['fileSha256']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
