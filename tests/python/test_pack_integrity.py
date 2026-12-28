import io
import json
import warnings
import zipfile
from pathlib import Path

import pytest

import build_pack

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = REPO_ROOT / "config" / "pack-config.json"
ICON_PATH = REPO_ROOT / "assets" / "pack_icon.png"
BOOT_MARKER = "PrismSculpt: initialized phase=3 preview"

BP_FOLDER = "PrismSculpt_BP"
RP_FOLDER = "PrismSculpt_RP"

ALLOWED_ADDON_ENTRIES = [
    f"{BP_FOLDER}/manifest.json",
    f"{BP_FOLDER}/pack_icon.png",
    f"{BP_FOLDER}/scripts/main.js",
    f"{RP_FOLDER}/manifest.json",
    f"{RP_FOLDER}/pack_icon.png",
]


def valid_config():
    return build_pack.validate_config(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))


def bundle_bytes():
    return (
        'import { system } from "@minecraft/server";\n'
        f'console.info("{BOOT_MARKER}");\n'
    ).encode("utf-8")


def manifests_as_bytes(config):
    manifests = build_pack.generate_manifests(config)
    return (
        build_pack.serialize_json(manifests["behavior"]).encode("utf-8"),
        build_pack.serialize_json(manifests["resource"]).encode("utf-8"),
    )


def addon_entries(config):
    bp_manifest, rp_manifest = manifests_as_bytes(config)
    icon = ICON_PATH.read_bytes()
    return {
        f"{BP_FOLDER}/manifest.json": bp_manifest,
        f"{BP_FOLDER}/pack_icon.png": icon,
        f"{BP_FOLDER}/scripts/main.js": bundle_bytes(),
        f"{RP_FOLDER}/manifest.json": rp_manifest,
        f"{RP_FOLDER}/pack_icon.png": icon,
    }


def make_addon(entries):
    return build_pack.build_deterministic_zip(entries)


def bp_pack_entries(config):
    bp_manifest, _ = manifests_as_bytes(config)
    return {
        "manifest.json": bp_manifest,
        "pack_icon.png": ICON_PATH.read_bytes(),
        "scripts/main.js": bundle_bytes(),
    }


def rp_pack_entries(config):
    _, rp_manifest = manifests_as_bytes(config)
    return {
        "manifest.json": rp_manifest,
        "pack_icon.png": ICON_PATH.read_bytes(),
    }


def test_valid_addon_archive_passes_and_reopens():
    config = valid_config()
    data = make_addon(addon_entries(config))
    build_pack.validate_addon_archive(data, config)

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        assert zf.testzip() is None
        assert sorted(zf.namelist()) == sorted(ALLOWED_ADDON_ENTRIES)
        assert len(zf.namelist()) == 5
        bp = json.loads(zf.read(f"{BP_FOLDER}/manifest.json"))
        rp = json.loads(zf.read(f"{RP_FOLDER}/manifest.json"))
        assert bp["header"]["uuid"] == config["behaviorPack"]["uuid"]
        assert rp["header"]["uuid"] == config["resourcePack"]["uuid"]
        assert bp["dependencies"][0]["uuid"] == rp["header"]["uuid"]
        assert zf.read(f"{BP_FOLDER}/scripts/main.js") == bundle_bytes()


@pytest.mark.parametrize("missing_name", ALLOWED_ADDON_ENTRIES)
def test_addon_rejects_missing_required_file(missing_name):
    config = valid_config()
    entries = addon_entries(config)
    del entries[missing_name]
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)missing required"):
        build_pack.validate_addon_archive(make_addon(entries), config)


@pytest.mark.parametrize(
    "extra_name",
    [
        ".git/config",
        "node_modules/left-pad/index.js",
        "src/main.ts",
        "tests/unit/config.test.mjs",
        "PrismSculpt_BP/tests/unit.test.mjs",
        "README.md",
        ".env",
        "PrismSculpt_BP/__pycache__/x.pyc",
        "PrismSculpt_RP/scripts/main.js",
        "PrismSculpt_BP/scripts/extra.js",
        "root-extra.txt",
    ],
)
def test_addon_rejects_forbidden_or_unexpected_entries(extra_name):
    config = valid_config()
    entries = addon_entries(config)
    entries[extra_name] = b"forbidden"
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)unexpected|forbidden"):
        build_pack.validate_addon_archive(make_addon(entries), config)


@pytest.mark.parametrize(
    "bad_name",
    ["../evil", "/etc/passwd", "PrismSculpt_BP/../../evil", "PrismSculpt_BP\\manifest.json"],
)
def test_addon_rejects_unsafe_entry_paths(bad_name):
    config = valid_config()
    entries = addon_entries(config)
    entries[bad_name] = b"evil"
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)unsafe|entry"):
        build_pack.validate_addon_archive(make_addon(entries), config)


def test_addon_rejects_rp_dependency_mismatch():
    config = valid_config()
    entries = addon_entries(config)
    bp = json.loads(entries[f"{BP_FOLDER}/manifest.json"])
    bp["dependencies"][0]["uuid"] = "00000000-0000-4000-8000-000000000000"
    entries[f"{BP_FOLDER}/manifest.json"] = json.dumps(bp, indent=2).encode("utf-8")
    with pytest.raises(build_pack.PackValidationError, match=r"RP dependency"):
        build_pack.validate_addon_archive(make_addon(entries), config)

    entries = addon_entries(config)
    bp = json.loads(entries[f"{BP_FOLDER}/manifest.json"])
    bp["dependencies"][0]["version"] = [0, 2, 0]
    entries[f"{BP_FOLDER}/manifest.json"] = json.dumps(bp, indent=2).encode("utf-8")
    with pytest.raises(build_pack.PackValidationError, match=r"RP dependency"):
        build_pack.validate_addon_archive(make_addon(entries), config)


def test_addon_rejects_script_entry_missing_from_archive():
    config = valid_config()
    entries = addon_entries(config)
    bp = json.loads(entries[f"{BP_FOLDER}/manifest.json"])
    script_module = next(m for m in bp["modules"] if m["type"] == "script")
    script_module["entry"] = "scripts/missing.js"
    entries[f"{BP_FOLDER}/manifest.json"] = json.dumps(bp, indent=2).encode("utf-8")
    with pytest.raises(build_pack.PackValidationError, match=r"entry.*missing|missing.*entry"):
        build_pack.validate_addon_archive(make_addon(entries), config)


def test_addon_rejects_empty_files_and_bad_icon_and_bundle():
    config = valid_config()

    entries = addon_entries(config)
    entries[f"{BP_FOLDER}/scripts/main.js"] = b""
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)empty"):
        build_pack.validate_addon_archive(make_addon(entries), config)

    entries = addon_entries(config)
    entries[f"{RP_FOLDER}/pack_icon.png"] = b"not a png"
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)png"):
        build_pack.validate_addon_archive(make_addon(entries), config)

    entries = addon_entries(config)
    entries[f"{BP_FOLDER}/scripts/main.js"] = b'console.info("no marker");\n'
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)boot marker"):
        build_pack.validate_addon_archive(make_addon(entries), config)

    entries = addon_entries(config)
    entries[f"{BP_FOLDER}/scripts/main.js"] = (
        f'console.info("{BOOT_MARKER}");\n//# sourceMappingURL=main.js.map\n'
    ).encode("utf-8")
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)source map"):
        build_pack.validate_addon_archive(make_addon(entries), config)

    entries = addon_entries(config)
    entries[f"{BP_FOLDER}/scripts/main.js"] = (
        f'import test from "node:test";\nconsole.info("{BOOT_MARKER}");\n'
    ).encode("utf-8")
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)test"):
        build_pack.validate_addon_archive(make_addon(entries), config)


def test_addon_rejects_corrupt_zip_and_duplicate_entries():
    config = valid_config()
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)zip"):
        build_pack.validate_addon_archive(b"not a zip file", config)

    buf = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for name, payload in addon_entries(config).items():
                zf.writestr(name, payload)
            zf.writestr(f"{BP_FOLDER}/manifest.json", b"{}")
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)duplicate"):
        build_pack.validate_addon_archive(buf.getvalue(), config)


def test_valid_separate_mcpack_archives_validate():
    config = valid_config()
    bp_data = make_addon(bp_pack_entries(config))
    rp_data = make_addon(rp_pack_entries(config))

    build_pack.validate_mcpack_archive(bp_data, config, kind="behaviorPack")
    build_pack.validate_mcpack_archive(rp_data, config, kind="resourcePack")

    with zipfile.ZipFile(io.BytesIO(bp_data)) as zf:
        assert sorted(zf.namelist()) == ["manifest.json", "pack_icon.png", "scripts/main.js"]
    with zipfile.ZipFile(io.BytesIO(rp_data)) as zf:
        assert sorted(zf.namelist()) == ["manifest.json", "pack_icon.png"]


def test_mcpack_rejects_unexpected_missing_and_unsafe_entries():
    config = valid_config()

    bp_entries = bp_pack_entries(config)
    bp_entries["README.md"] = b"nope"
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)unexpected|forbidden"):
        build_pack.validate_mcpack_archive(
            make_addon(bp_entries), config, kind="behaviorPack"
        )

    rp_entries = rp_pack_entries(config)
    rp_entries["scripts/main.js"] = bundle_bytes()
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)unexpected|forbidden"):
        build_pack.validate_mcpack_archive(
            make_addon(rp_entries), config, kind="resourcePack"
        )

    bp_entries = bp_pack_entries(config)
    del bp_entries["scripts/main.js"]
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)missing required"):
        build_pack.validate_mcpack_archive(
            make_addon(bp_entries), config, kind="behaviorPack"
        )

    rp_entries = rp_pack_entries(config)
    del rp_entries["pack_icon.png"]
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)missing required"):
        build_pack.validate_mcpack_archive(
            make_addon(rp_entries), config, kind="resourcePack"
        )

    bp_entries = bp_pack_entries(config)
    bp_entries["../evil"] = b"nope"
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)unsafe|entry"):
        build_pack.validate_mcpack_archive(
            make_addon(bp_entries), config, kind="behaviorPack"
        )


def test_mcpack_rejects_wrong_kind_configuration():
    config = valid_config()
    rp_data = make_addon(rp_pack_entries(config))
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)kind|behaviorPack|resourcePack"):
        build_pack.validate_mcpack_archive(rp_data, config, kind="behaviorPack")

    bp_data = make_addon(bp_pack_entries(config))
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)kind|behaviorPack|resourcePack"):
        build_pack.validate_mcpack_archive(bp_data, config, kind="resourcePack")


def test_addon_rejects_stale_phase_1_boot_marker_bundle():
    config = valid_config()
    entries = addon_entries(config)
    entries[f"{BP_FOLDER}/scripts/main.js"] = (
        'console.info("PrismSculpt: initialized phase=1 preview");\n'
    ).encode("utf-8")
    with pytest.raises(build_pack.PackValidationError, match=r"(?i)boot marker"):
        build_pack.validate_addon_archive(make_addon(entries), config)


def test_phase_2_archive_allowlist_excludes_phase_2_source_and_tests():
    config = valid_config()
    assert sorted(build_pack._allowed_addon_entries(config)) == sorted(ALLOWED_ADDON_ENTRIES)
    assert len(build_pack._allowed_addon_entries(config)) == 5
    for entry in build_pack._allowed_addon_entries(config):
        assert entry.endswith((".json", ".png", "scripts/main.js"))
        assert "tests/" not in entry and "src/" not in entry and "docs/" not in entry
