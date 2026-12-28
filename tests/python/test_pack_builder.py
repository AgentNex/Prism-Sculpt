import copy
import hashlib
import io
import json
import zipfile
from pathlib import Path

import pytest

import build_pack

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = REPO_ROOT / "config" / "pack-config.json"

EXPECTED_BP_MANIFEST = {
    "format_version": 2,
    "header": {
        "name": "PrismSculpt BP",
        "description": "PrismSculpt behavior pack - Phase 3 preview.",
        "uuid": "7b64fe7b-d02c-47b3-9260-cd4464630abf",
        "version": [0, 1, 0],
        "min_engine_version": [1, 21, 90],
    },
    "modules": [
        {
            "type": "data",
            "uuid": "884eb08a-894a-4070-b2eb-23b7d5deb2e8",
            "version": [1, 0, 0],
        },
        {
            "type": "script",
            "language": "javascript",
            "uuid": "8af49a83-8dad-4962-a336-e83436e2183a",
            "version": [1, 0, 0],
            "entry": "scripts/main.js",
        },
    ],
    "dependencies": [
        {"uuid": "563333b9-df1f-47da-9849-b554996c05d0", "version": [0, 1, 0]},
        {"module_name": "@minecraft/server", "version": "2.0.0"},
        {"module_name": "@minecraft/server-ui", "version": "2.0.0"},
    ],
}

EXPECTED_RP_MANIFEST = {
    "format_version": 2,
    "header": {
        "name": "PrismSculpt RP",
        "description": "PrismSculpt resource pack - Phase 3 preview.",
        "uuid": "563333b9-df1f-47da-9849-b554996c05d0",
        "version": [0, 1, 0],
        "min_engine_version": [1, 21, 90],
    },
    "modules": [
        {
            "type": "resources",
            "uuid": "120c7bcc-b474-4995-b402-e4642084a0e5",
            "version": [1, 0, 0],
        }
    ],
}


def raw_config():
    return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))


def valid_config():
    return build_pack.validate_config(raw_config())


def get_manifest(raw):
    return build_pack.generate_manifests(build_pack.validate_config(raw))


def module_of(manifest, module_type):
    return next(m for m in manifest["modules"] if m["type"] == module_type)


def test_shipped_config_is_valid_and_matches_locked_values():
    config = build_pack.validate_config(raw_config())
    assert config["product"] == "PrismSculpt"
    assert config["namespace"] == "prismsculpt"
    assert config["version"] == [0, 1, 0]
    assert config["minEngineVersion"] == [1, 21, 90]
    assert config["api"] == {"server": "2.0.0", "serverUi": "2.0.0"}
    assert config["behaviorPack"]["description"] == "PrismSculpt behavior pack - Phase 3 preview."
    assert config["behaviorPack"]["uuid"] == "7b64fe7b-d02c-47b3-9260-cd4464630abf"
    assert config["behaviorPack"]["dataModuleUuid"] == "884eb08a-894a-4070-b2eb-23b7d5deb2e8"
    assert config["behaviorPack"]["scriptModuleUuid"] == "8af49a83-8dad-4962-a336-e83436e2183a"
    assert config["resourcePack"]["description"] == "PrismSculpt resource pack - Phase 3 preview."
    assert config["resourcePack"]["uuid"] == "563333b9-df1f-47da-9849-b554996c05d0"
    assert config["resourcePack"]["resourcesModuleUuid"] == "120c7bcc-b474-4995-b402-e4642084a0e5"
    assert config["scriptEntry"] == "scripts/main.js"
    assert config["moduleVersion"] == [1, 0, 0]
    assert config["outputs"] == {
        "directory": "dist",
        "addon": "PrismSculpt.mcaddon",
        "behaviorPack": "PrismSculpt_BP.mcpack",
        "resourcePack": "PrismSculpt_RP.mcpack",
    }
    assert config["bds"]["version"] == "1.26.71.1"


def _mutate_duplicate_uuid(cfg):
    cfg["behaviorPack"]["dataModuleUuid"] = cfg["behaviorPack"]["uuid"]


def _mutate_duplicate_across_packs(cfg):
    cfg["resourcePack"]["resourcesModuleUuid"] = cfg["behaviorPack"]["scriptModuleUuid"]


def _mutate_malformed_uuid(cfg):
    cfg["resourcePack"]["uuid"] = "not-a-uuid"


def _mutate_uppercase_uuid(cfg):
    cfg["behaviorPack"]["uuid"] = cfg["behaviorPack"]["uuid"].upper()


@pytest.mark.parametrize(
    "mutate,match",
    [
        (_mutate_duplicate_uuid, r"unique|duplicate"),
        (_mutate_duplicate_across_packs, r"unique|duplicate"),
        (_mutate_malformed_uuid, r"UUID|uuid"),
        (_mutate_uppercase_uuid, r"canonical|UUID|uuid"),
        (lambda c: c.pop("api"), r"api"),
        (lambda c: c.__setitem__("version", [0, -1, 0]), r"version"),
        (lambda c: c.__setitem__("version", [0, 1]), r"version"),
        (lambda c: c.__setitem__("version", [0, True, 0]), r"version"),
        (lambda c: c.__setitem__("version", [0, 1, 100000]), r"version"),
        (lambda c: c["api"].__setitem__("server", "2.0.0-beta"), r"stable|prerelease|api"),
        (lambda c: c["api"].__setitem__("serverUi", "2.0"), r"stable|prerelease|api"),
        (lambda c: c.__setitem__("minEngineVersion", [1, 21, 80]), r"minEngineVersion"),
        (lambda c: c.__setitem__("moduleVersion", [1, 0]), r"moduleVersion"),
        (lambda c: c["behaviorPack"].__setitem__("folder", "../PrismSculpt_BP"), r"folder"),
        (lambda c: c["behaviorPack"].__setitem__("folder", "Other_BP"), r"folder"),
        (lambda c: c["resourcePack"].__setitem__("folder", "PrismSculpt_RP/sub"), r"folder"),
        (lambda c: c.__setitem__("scriptEntry", "/scripts/main.js"), r"scriptEntry"),
        (lambda c: c.__setitem__("scriptEntry", "../main.js"), r"scriptEntry"),
        (lambda c: c.__setitem__("scriptEntry", "scripts/main.ts"), r"scriptEntry"),
        (lambda c: c.__setitem__("packIcon", "../icon.png"), r"packIcon"),
        (lambda c: c["outputs"].__setitem__("addon", "PrismSculpt.zip"), r"addon|mcaddon"),
        (lambda c: c["outputs"].__setitem__("behaviorPack", "PrismSculpt_BP.mcaddon"), r"behaviorPack|mcpack"),
    ],
)
def test_config_rejects_invalid_values(mutate, match):
    cfg = raw_config()
    mutate(cfg)
    with pytest.raises(build_pack.PackValidationError, match=match):
        build_pack.validate_config(cfg)


def test_generates_expected_manifests():
    manifests = build_pack.generate_manifests(valid_config())
    assert manifests == {
        "behavior": EXPECTED_BP_MANIFEST,
        "resource": EXPECTED_RP_MANIFEST,
    }
    build_pack.validate_manifests(
        manifests["behavior"],
        manifests["resource"],
        valid_config(),
        present_behavior_files={"manifest.json", "pack_icon.png", "scripts/main.js"},
        present_resource_files={"manifest.json", "pack_icon.png"},
    )


def test_serialize_json_is_utf8_pretty_and_newline_terminated():
    text = build_pack.serialize_json({"name": "PrismSculpt \u00e9", "items": [1, 2]})
    assert text.endswith("\n")
    assert "\n  " in text
    assert "\u00e9" in text
    assert json.loads(text) == {"name": "PrismSculpt \u00e9", "items": [1, 2]}


def _mut_missing_entry(bp, rp, cfg):
    del module_of(bp, "script")["entry"]


def _mut_missing_server_dep(bp, rp, cfg):
    bp["dependencies"] = [d for d in bp["dependencies"] if d.get("module_name") != "@minecraft/server"]


def _mut_missing_server_ui_dep(bp, rp, cfg):
    bp["dependencies"] = [d for d in bp["dependencies"] if d.get("module_name") != "@minecraft/server-ui"]


def _mut_wrong_rp_dependency_uuid(bp, rp, cfg):
    bp["dependencies"][0]["uuid"] = "00000000-0000-4000-8000-000000000000"


def _mut_wrong_rp_dependency_version(bp, rp, cfg):
    bp["dependencies"][0]["version"] = [0, 2, 0]


def _mut_beta_api_version(bp, rp, cfg):
    bp["dependencies"][1]["version"] = "2.0.0-beta"


def _mut_wrong_min_engine(bp, rp, cfg):
    bp["header"]["min_engine_version"] = [1, 21, 80]


def _mut_wrong_format_version(bp, rp, cfg):
    bp["format_version"] = 1


def _mut_duplicate_uuid_across_manifests(bp, rp, cfg):
    rp["modules"][0]["uuid"] = bp["header"]["uuid"]


def _mut_wrong_data_module_uuid(bp, rp, cfg):
    module_of(bp, "data")["uuid"] = bp["header"]["uuid"]


def _mut_missing_resource_module(bp, rp, cfg):
    rp["modules"] = []


@pytest.mark.parametrize(
    "mutate,match",
    [
        (_mut_missing_entry, r"entry"),
        (_mut_missing_server_dep, r"@minecraft/server"),
        (_mut_missing_server_ui_dep, r"@minecraft/server-ui"),
        (_mut_wrong_rp_dependency_uuid, r"RP dependency"),
        (_mut_wrong_rp_dependency_version, r"RP dependency"),
        (_mut_beta_api_version, r"stable|prerelease|beta"),
        (_mut_wrong_min_engine, r"min_engine_version"),
        (_mut_wrong_format_version, r"format_version"),
        (_mut_duplicate_uuid_across_manifests, r"duplicate|unique"),
        (_mut_wrong_data_module_uuid, r"UUID|uuid"),
        (_mut_missing_resource_module, r"resources module"),
    ],
)
def test_manifest_validation_rejects_malformed_manifests(mutate, match):
    cfg = valid_config()
    manifests = build_pack.generate_manifests(cfg)
    bp = manifests["behavior"]
    rp = manifests["resource"]
    mutate(bp, rp, cfg)
    with pytest.raises(build_pack.PackValidationError, match=match):
        build_pack.validate_manifests(bp, rp, cfg)


def test_manifest_validation_rejects_script_entry_missing_from_archive():
    cfg = valid_config()
    manifests = build_pack.generate_manifests(cfg)
    with pytest.raises(build_pack.PackValidationError, match=r"entry.*missing|missing.*entry"):
        build_pack.validate_manifests(
            manifests["behavior"],
            manifests["resource"],
            cfg,
            present_behavior_files={"manifest.json", "pack_icon.png"},
        )


def test_manifest_validation_accepts_mutated_copy_without_touching_inputs():
    cfg = valid_config()
    manifests = build_pack.generate_manifests(cfg)
    snapshot = copy.deepcopy(manifests)
    build_pack.validate_manifests(manifests["behavior"], manifests["resource"], cfg)
    assert manifests == snapshot


def test_deterministic_zip_bytes_order_and_metadata():
    entries_a = {
        "scripts/main.js": b"bundle",
        "b.txt": b"beta",
        "a.txt": b"alpha",
    }
    entries_b = list(reversed(list(entries_a.items())))
    zip_a = build_pack.build_deterministic_zip(entries_a)
    zip_b = build_pack.build_deterministic_zip(entries_b)
    assert zip_a == zip_b
    assert build_pack.sha256_hex(zip_a) == hashlib.sha256(zip_a).hexdigest()

    with zipfile.ZipFile(io.BytesIO(zip_a)) as zf:
        assert zf.namelist() == ["a.txt", "b.txt", "scripts/main.js"]
        assert zf.testzip() is None
        for info in zf.infolist():
            assert info.date_time == (1980, 1, 1, 0, 0, 0)
            assert info.compress_type == zipfile.ZIP_DEFLATED
            assert info.external_attr == 0o100644 << 16
            assert info.create_system == 3
        assert zf.read("a.txt") == b"alpha"
        assert zf.read("b.txt") == b"beta"
        assert zf.read("scripts/main.js") == b"bundle"


def test_deterministic_zip_rejects_duplicate_and_unsafe_names():
    with pytest.raises(build_pack.PackValidationError, match=r"duplicate"):
        build_pack.build_deterministic_zip([("a.txt", b"1"), ("a.txt", b"2")])
    for bad_name in ("../evil", "/abs.txt", "a/../../evil", "a\\b.txt"):
        with pytest.raises(build_pack.PackValidationError):
            build_pack.build_deterministic_zip({bad_name: b"x"})


def test_sha256_helpers_and_sidecar_format():
    digest = build_pack.sha256_hex(b"abc")
    assert digest == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    assert build_pack.format_sha256_sidecar("PrismSculpt.mcaddon", digest) == (
        f"{digest}  PrismSculpt.mcaddon\n"
    )


def test_release_mode_fails_clearly(capsys):
    with pytest.raises(build_pack.PackBuildError, match=r"(?i)preview") as excinfo:
        build_pack.build_pack(mode="release", root=REPO_ROOT)
    assert "phase 3" in str(excinfo.value).lower()
    assert "palette" in str(excinfo.value).lower()
    rc = build_pack.main(["--mode", "release", "--config", str(CONFIG_PATH)])
    captured = capsys.readouterr()
    assert rc != 0
    assert "preview" in captured.err.lower()
    assert "phase 3" in captured.err.lower()


def test_boot_marker_is_phase_2_preview():
    assert build_pack.BOOT_MARKER == "PrismSculpt: initialized phase=3 preview"


def test_palette_report_and_generated_database_are_consistent():
    report = build_pack._validate_palette(REPO_ROOT)
    assert report["schemaVersion"] == "1"
    assert report["entryCount"] == 221
    assert report["targetEntries"] == 500
    assert report["shortfall"] == 279
    assert report["schemaValidationPassed"] is True
    db_bytes = (REPO_ROOT / report["output"]).read_bytes()
    assert len(db_bytes) == report["fileBytes"]
    assert hashlib.sha256(db_bytes).hexdigest() == report["fileSha256"]


def test_palette_validation_rejects_tampered_report_or_database(tmp_path):
    report = json.loads((REPO_ROOT / "data/palette/palette-report.json").read_text(encoding="utf-8"))
    db_bytes = (REPO_ROOT / report["output"]).read_bytes()
    (tmp_path / "data/palette").mkdir(parents=True)
    (tmp_path / "src/color").mkdir(parents=True)
    (tmp_path / "src/color/palette_db.js").write_bytes(db_bytes)

    tampered = copy.deepcopy(report)
    tampered["entryCount"] += 1
    (tmp_path / "data/palette/palette-report.json").write_text(
        json.dumps(tampered), encoding="utf-8"
    )
    with pytest.raises(build_pack.PackBuildError):
        build_pack._validate_palette(tmp_path)

    (tmp_path / "data/palette/palette-report.json").write_text(
        json.dumps(report), encoding="utf-8"
    )
    (tmp_path / "src/color/palette_db.js").write_bytes(db_bytes + b"\n")
    with pytest.raises(build_pack.PackBuildError):
        build_pack._validate_palette(tmp_path)
