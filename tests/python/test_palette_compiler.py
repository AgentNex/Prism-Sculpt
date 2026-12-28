import copy
import hashlib
import json
import struct
import zlib
from pathlib import Path

import pytest

from tools.palette import compile_palette, texture_metrics

REPO_ROOT = Path(__file__).resolve().parents[2]


def make_png(width, height, pixels, color_type=6, palette=None, transparency=None):
    """Build a tiny deterministic PNG for testing (no external image library)."""
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color_type]
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            px = pixels[y * width + x]
            if color_type == 3:
                raw.append(px)
            elif channels == 1:
                raw.extend(px[:1])
            elif channels == 2:
                raw.extend(px[:2])
            elif channels == 3:
                raw.extend(px[:3])
            else:
                raw.extend(px[:4])

    def chunk(kind, data):
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    png = bytearray(b"\x89PNG\r\n\x1a\n")
    png.extend(chunk(b"IHDR", ihdr))
    if palette is not None:
        png.extend(chunk(b"PLTE", bytes(palette)))
    if transparency is not None:
        png.extend(chunk(b"tRNS", bytes(transparency)))
    png.extend(chunk(b"IDAT", zlib.compress(bytes(raw))))
    png.extend(chunk(b"IEND", b""))
    return bytes(png)


def minimal_source(records=None):
    return {
        "schemaVersion": "1",
        "provenance": {
            "source": "test-fixture",
            "url": "https://example.invalid/test",
            "version": "v1",
            "extractionDate": "2026-01-01",
            "license": "MIT",
            "usageNotes": "Synthetic fixture for validation tests.",
            "measurementMethod": "Synthetic deterministic RGBA mean and luminance stddev.",
            "transformationParameters": {"alphaThreshold": 128},
        },
        "records": records
        if records is not None
        else [
            {
                "id": "minecraft:stone",
                "srgb": [125, 125, 125],
                "variance": 0.0123,
                "flags": 1,
            },
            {
                "id": "minecraft:dirt",
                "srgb": [134, 96, 67],
                "variance": 0.05,
                "flags": 1,
            },
        ],
    }


def write_project(tmp_path, source=None, overrides=None, config_updates=None):
    palette_dir = tmp_path / "data" / "palette"
    palette_dir.mkdir(parents=True)
    src = source if source is not None else minimal_source()
    (palette_dir / "source_measurements.json").write_text(json.dumps(src), encoding="utf-8")
    ov = overrides if overrides is not None else {"schemaVersion": "1", "records": []}
    (palette_dir / "overrides.json").write_text(json.dumps(ov), encoding="utf-8")
    config = {
        "schemaVersion": "1",
        "sourceMeasurements": "data/palette/source_measurements.json",
        "overrides": "data/palette/overrides.json",
        "output": "src/color/palette_db.js",
        "declaration": "src/color/palette_db.d.ts",
        "report": "data/palette/palette-report.json",
        "targetEntries": 500,
        "rounding": {"labDecimals": 6, "hsvDecimals": 4, "varianceDecimals": 4},
    }
    if config_updates:
        config.update(config_updates)
    (palette_dir / "config.json").write_text(json.dumps(config), encoding="utf-8")
    return tmp_path


def test_texture_metrics_average_variance_and_alpha_handling():
    # Two opaque pixels and one transparent pixel (ignored).
    png = make_png(
        3,
        1,
        [(255, 0, 0, 255), (0, 0, 255, 255), (255, 255, 255, 0)],
        color_type=6,
    )
    metrics = texture_metrics.compute_texture_metrics(png)
    assert metrics["srgb"] == [128, 0, 128]
    assert metrics["includedPixels"] == 2
    assert metrics["totalPixels"] == 3
    assert metrics["variance"] == 0.0702

    # All-transparent texture is rejected rather than defaulted.
    empty = make_png(1, 1, [(10, 10, 10, 0)], color_type=6)
    with pytest.raises(texture_metrics.TextureMetricError):
        texture_metrics.compute_texture_metrics(empty)


def test_texture_metrics_rgb_and_indexed_png_determinism():
    rgb = make_png(2, 2, [(200, 100, 50), (100, 200, 150), (0, 0, 0), (255, 255, 255)], color_type=2)
    a = texture_metrics.compute_texture_metrics(rgb)
    b = texture_metrics.compute_texture_metrics(rgb)
    assert a == b
    assert a["srgb"] == [139, 139, 114]
    assert 0 <= a["variance"] <= 1

    indexed = make_png(
        2,
        1,
        [0, 1],
        color_type=3,
        palette=[255, 0, 0, 0, 0, 255],
        transparency=[255, 128],
    )
    metrics = texture_metrics.compute_texture_metrics(indexed)
    assert metrics["srgb"] == [128, 0, 128]
    assert metrics["includedPixels"] == 2

    greyscale = make_png(1, 1, [(120,)], color_type=0)
    assert texture_metrics.compute_texture_metrics(greyscale)["srgb"] == [120, 120, 120]


def test_compile_palette_rejects_bad_schema_provenance_ranges_and_rounding(tmp_path):
    bad = minimal_source()
    bad["schemaVersion"] = "2"
    root = write_project(tmp_path / "v", source=bad)
    with pytest.raises(compile_palette.PaletteCompileError, match="schemaVersion"):
        compile_palette.compile_palette(root)

    bad = minimal_source()
    del bad["provenance"]["license"]
    root = write_project(tmp_path / "p", source=bad)
    with pytest.raises(compile_palette.PaletteCompileError, match="provenance"):
        compile_palette.compile_palette(root)

    bad = minimal_source()
    bad["records"][0]["srgb"] = [256, 0, 0]
    root = write_project(tmp_path / "r", source=bad)
    with pytest.raises(compile_palette.PaletteCompileError, match="srgb"):
        compile_palette.compile_palette(root)

    bad = minimal_source()
    bad["records"][0]["variance"] = 1.2
    root = write_project(tmp_path / "var", source=bad)
    with pytest.raises(compile_palette.PaletteCompileError, match="variance"):
        compile_palette.compile_palette(root)

    bad = minimal_source()
    bad["records"][0]["flags"] = 1 << 9
    root = write_project(tmp_path / "flags", source=bad)
    with pytest.raises(compile_palette.PaletteCompileError, match="flags"):
        compile_palette.compile_palette(root)

    bad = minimal_source()
    bad["records"].append(dict(bad["records"][0]))
    root = write_project(tmp_path / "dup", source=bad)
    with pytest.raises(compile_palette.PaletteCompileError, match="duplicate|Duplicate"):
        compile_palette.compile_palette(root)


def test_compile_palette_rounding_overrides_determinism_and_version(tmp_path):
    source = minimal_source()
    source["records"][0]["variance"] = 0.123456
    overrides = {
        "schemaVersion": "1",
        "records": [
            {
                "id": "minecraft:granite",
                "srgb": [153, 108, 89],
                "variance": 0.02345,
                "flags": 1,
                "provenance": {
                    "source": "verified-override",
                    "version": "v1",
                    "license": "MIT",
                    "measurementMethod": "Manual verified override fixture",
                },
            }
        ],
    }
    root = write_project(tmp_path / "a", source=source, overrides=overrides)
    first = compile_palette.compile_palette(root)
    js_one = (root / "src" / "color" / "palette_db.js").read_bytes()
    report_one = (root / "data" / "palette" / "palette-report.json").read_bytes()
    second = compile_palette.compile_palette(root)
    assert js_one == (root / "src" / "color" / "palette_db.js").read_bytes()
    assert report_one == (root / "data" / "palette" / "palette-report.json").read_bytes()
    assert first["entriesSha256"] == second["entriesSha256"]

    report = json.loads(report_one)
    assert report["schemaVersion"] == "1"
    assert report["entryCount"] == 3
    assert report["targetEntries"] == 500
    assert report["shortfall"] == 497
    assert "below" in report["shortfallReason"].lower()
    assert report["schemaValidationPassed"] is True
    assert report["entriesSha256"] == hashlib.sha256(
        json.dumps(first["entries"], sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()

    js_text = js_one.decode("utf-8")
    assert 'export const PALETTE_SCHEMA_VERSION = "1";' in js_text
    assert "minecraft:granite" in js_text
    assert "PALETTE_ENTRIES" in js_text
    assert "FULL_CUBE" not in js_text  # runtime exports data, not enum comments

    # Overrides can also replace an existing id and must still carry provenance.
    bad_override = copy.deepcopy(overrides)
    del bad_override["records"][0]["provenance"]
    bad_root = write_project(tmp_path / "b", source=source, overrides=bad_override)
    with pytest.raises(compile_palette.PaletteCompileError, match="provenance"):
        compile_palette.compile_palette(bad_root)


def test_repository_palette_is_verified_shortfall_reported_and_hashed():
    report = compile_palette.compile_palette(REPO_ROOT, check=True)
    entries = report["entries"]
    assert report["schemaVersion"] == "1"
    assert report["entryCount"] == len(entries) == 221
    assert report["targetEntries"] == 500
    assert report["shortfall"] == 500 - len(entries)
    assert "shortfall" in report["shortfallReason"].lower() or "below" in report["shortfallReason"].lower()
    ids = [entry["id"] for entry in entries]
    assert ids == sorted(ids)
    assert len(ids) == len(set(ids))
    assert all(i.startswith("minecraft:") for i in ids)
    source_by_id = {
        record["id"]: record
        for record in json.loads(
            (REPO_ROOT / "data" / "palette" / "source_measurements.json").read_text(encoding="utf-8")
        )["records"]
    }
    for entry in entries:
        assert set(entry) <= {"id", "lab", "hsv", "v", "flags", "familyKey", "stateKeys"}
        assert "srgb" not in entry
        assert len(entry["lab"]) == 3
        assert len(entry["hsv"]) == 3
        assert 0 <= entry["hsv"][0] < 360
        assert 0 <= entry["hsv"][1] <= 1 and 0 <= entry["hsv"][2] <= 1
        assert 0 <= entry["v"] <= 1
        assert 0 <= entry["flags"] <= compile_palette.ALL_PALETTE_FLAGS
        assert entry["flags"] & compile_palette.PaletteFlags.FULL_CUBE
        assert "familyKey" not in entry
        assert "stateKeys" not in entry
        reconstructed = compile_palette.hsv_to_srgb8(*entry["hsv"])
        assert list(reconstructed) == source_by_id[entry["id"]]["srgb"]
    provenance = report["provenance"]
    assert provenance["source"] == "MCBlockColors"
    assert provenance["license"] == "MIT"
    assert provenance["version"] == "e8b3f57cdd012ada1344d20efce4c157602ecb83"
    assert provenance["extractionDate"] == "2026-12-28"
    assert provenance["measurementMethod"]
    output_path = REPO_ROOT / "src" / "color" / "palette_db.js"
    file_bytes = output_path.read_bytes()
    assert hashlib.sha256(file_bytes).hexdigest() == report["fileSha256"]
    assert len(file_bytes) == report["fileBytes"]
    disk_report = json.loads((REPO_ROOT / "data" / "palette" / "palette-report.json").read_text())
    assert disk_report["entriesSha256"] == report["entriesSha256"]


def test_check_mode_never_rewrites_outputs_and_detects_declaration_drift(tmp_path):
    root = write_project(tmp_path / "p")
    compile_palette.compile_palette(root)
    output = root / "src/color/palette_db.js"
    declaration = root / "src/color/palette_db.d.ts"
    report = root / "data/palette/palette-report.json"

    compile_palette.compile_palette(root, check=True)  # clean check passes

    output.write_text("tampered", encoding="utf-8")
    with pytest.raises(compile_palette.PaletteCompileError, match="differ"):
        compile_palette.compile_palette(root, check=True)
    assert output.read_text(encoding="utf-8") == "tampered"  # never rewritten by --check

    compile_palette.compile_palette(root)
    declaration.write_text("stale declaration", encoding="utf-8")
    with pytest.raises(compile_palette.PaletteCompileError, match="differ"):
        compile_palette.compile_palette(root, check=True)
    assert declaration.read_text(encoding="utf-8") == "stale declaration"
    assert report.exists()
