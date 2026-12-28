#!/usr/bin/env python3
"""Deterministic Phase 3 build pipeline for PrismSculpt.

Usage:
    python3 build_pack.py [--mode preview|release] [--config config/pack-config.json]

Phase 3 is a preview runtime integration: this script validates the generated
verified palette database, type-checks the TypeScript source, bundles the full
runtime entry with local esbuild (embedding the immutable palette data), and
writes deterministic archives and SHA-256 sidecars. Release mode still fails
clearly until release requirements and versions are explicitly documented.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import uuid
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any, Mapping

REPO_ROOT = Path(__file__).resolve().parent
EXPECTED_PRODUCT = "PrismSculpt"
EXPECTED_NAMESPACE = "prismsculpt"
EXPECTED_MIN_ENGINE_VERSION = [1, 21, 90]
EXPECTED_BP_FOLDER = "PrismSculpt_BP"
EXPECTED_RP_FOLDER = "PrismSculpt_RP"
EXPECTED_SCRIPT_ENTRY = "scripts/main.js"
BOOT_MARKER = "PrismSculpt: initialized phase=3 preview"
PALETTE_REPORT_PATH = "data/palette/palette-report.json"
PALETTE_SCHEMA_VERSION = "1"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_VERSION_COMPONENT = 999
SEMVER_RE = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
BDS_VERSION_RE = re.compile(r"^\d+(?:\.\d+){1,3}$")

FIXED_ZIP_DATE_TIME = (1980, 1, 1, 0, 0, 0)
FIXED_ZIP_EXTERNAL_ATTR = 0o100644 << 16
FIXED_ZIP_CREATE_SYSTEM = 3


class PackValidationError(ValueError):
    """Raised when configuration, manifest, or archive validation fails."""


class PackBuildError(RuntimeError):
    """Raised when the build pipeline cannot complete."""


def _require_key(mapping: dict, key: str, name: str) -> Any:
    if key not in mapping:
        raise PackValidationError(f"Missing required field: {name}")
    return mapping[key]


def _require_mapping(value: Any, name: str) -> dict:
    if not isinstance(value, dict):
        raise PackValidationError(f"{name} must be a JSON object")
    return value


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _validate_version_list(value: Any, name: str) -> list[int]:
    message = (
        f"{name} must be a list of three integers in "
        f"0..{MAX_VERSION_COMPONENT}"
    )
    if not isinstance(value, list) or len(value) != 3:
        raise PackValidationError(message)
    for component in value:
        if not _is_int(component) or component < 0 or component > MAX_VERSION_COMPONENT:
            raise PackValidationError(message)
    return list(value)


def _validate_stable_semver(value: Any, name: str) -> str:
    if not isinstance(value, str) or SEMVER_RE.fullmatch(value) is None:
        raise PackValidationError(
            f"{name} must be an exact stable semantic version "
            "(e.g. 2.0.0, without prerelease suffix)"
        )
    return value


def _validate_uuid(value: Any, name: str) -> str:
    if not isinstance(value, str):
        raise PackValidationError(f"{name} must be a canonical UUID string")
    try:
        parsed = uuid.UUID(value)
    except (ValueError, AttributeError, TypeError) as exc:
        raise PackValidationError(f"{name} must be a canonical UUID string") from exc
    if str(parsed) != value:
        raise PackValidationError(
            f"{name} must be a canonical lowercase UUID string (got {value!r})"
        )
    return value


def _validate_relative_path(value: Any, name: str) -> str:
    if not isinstance(value, str) or not value or "\\" in value or value.startswith("/"):
        raise PackValidationError(f"{name} must be a relative path without traversal")
    if any(part in ("", ".", "..") for part in value.split("/")):
        raise PackValidationError(f"{name} must be a relative path without traversal")
    if PurePosixPath(value).is_absolute():
        raise PackValidationError(f"{name} must be a relative path without traversal")
    return value


def _validate_folder(value: Any, name: str, expected: str) -> str:
    if not isinstance(value, str) or value != expected:
        raise PackValidationError(
            f"{name} must equal '{expected}' (no path traversal)"
        )
    return value


def _validate_output_filename(value: Any, name: str, suffix: str) -> str:
    if (
        not isinstance(value, str)
        or not value
        or value in (".", "..")
        or "/" in value
        or "\\" in value
        or not value.endswith(suffix)
    ):
        raise PackValidationError(f"{name} must be a file name ending with {suffix}")
    return value


def _validate_unique_uuids(uuids: list[str], label: str = "manifest") -> None:
    seen: set[str] = set()
    for item in uuids:
        if item in seen:
            raise PackValidationError(f"duplicate UUID found in {label}: {item}")
        seen.add(item)


def load_config(config_path: str | os.PathLike[str]) -> dict:
    path = Path(config_path)
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise PackBuildError(f"Unable to read config file {path}: {exc}") from exc
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise PackValidationError(f"Config file {path} is not valid JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise PackValidationError("Config must be a JSON object")
    return data


def validate_config(config: dict) -> dict:
    if not isinstance(config, dict):
        raise PackValidationError("Config must be a JSON object")

    for key in (
        "product",
        "namespace",
        "version",
        "minEngineVersion",
        "api",
        "behaviorPack",
        "resourcePack",
        "scriptEntry",
        "packIcon",
        "moduleVersion",
        "outputs",
        "bds",
    ):
        _require_key(config, key, key)

    if config["product"] != EXPECTED_PRODUCT:
        raise PackValidationError(f"product must be '{EXPECTED_PRODUCT}'")
    if config["namespace"] != EXPECTED_NAMESPACE:
        raise PackValidationError(f"namespace must be '{EXPECTED_NAMESPACE}'")

    _validate_version_list(config["version"], "version")
    if config["minEngineVersion"] != EXPECTED_MIN_ENGINE_VERSION:
        raise PackValidationError("minEngineVersion must be [1, 21, 90]")
    _validate_version_list(config["moduleVersion"], "moduleVersion")

    api = _require_mapping(config["api"], "api")
    for key, label in (("server", "api.server"), ("serverUi", "api.serverUi")):
        _validate_stable_semver(_require_key(api, key, label), label)

    bp = _require_mapping(config["behaviorPack"], "behaviorPack")
    rp = _require_mapping(config["resourcePack"], "resourcePack")
    for section, name, expected_folder, uuid_keys in (
        (bp, "behaviorPack", EXPECTED_BP_FOLDER, ("dataModuleUuid", "scriptModuleUuid")),
        (rp, "resourcePack", EXPECTED_RP_FOLDER, ("resourcesModuleUuid",)),
    ):
        for key in ("folder", "name", "description", "uuid", *uuid_keys):
            _require_key(section, key, f"{name}.{key}")
        _validate_folder(section["folder"], f"{name}.folder", expected_folder)
        if not isinstance(section["name"], str) or not section["name"]:
            raise PackValidationError(f"{name}.name must be a non-empty string")
        if not isinstance(section["description"], str) or not section["description"]:
            raise PackValidationError(f"{name}.description must be a non-empty string")

    all_uuids = [
        _validate_uuid(bp["uuid"], "behaviorPack.uuid"),
        _validate_uuid(bp["dataModuleUuid"], "behaviorPack.dataModuleUuid"),
        _validate_uuid(bp["scriptModuleUuid"], "behaviorPack.scriptModuleUuid"),
        _validate_uuid(rp["uuid"], "resourcePack.uuid"),
        _validate_uuid(rp["resourcesModuleUuid"], "resourcePack.resourcesModuleUuid"),
    ]
    _validate_unique_uuids(all_uuids, "pack config")

    script_entry = config["scriptEntry"]
    if not isinstance(script_entry, str) or script_entry != EXPECTED_SCRIPT_ENTRY:
        raise PackValidationError(
            "scriptEntry must be the relative path 'scripts/main.js' ending in .js "
            "with no traversal"
        )

    icon = _validate_relative_path(config["packIcon"], "packIcon")
    if not icon.endswith(".png"):
        raise PackValidationError("packIcon must be a .png file")

    outputs = _require_mapping(config["outputs"], "outputs")
    for key in ("directory", "addon", "behaviorPack", "resourcePack"):
        _require_key(outputs, key, f"outputs.{key}")
    _validate_relative_path(outputs["directory"], "outputs.directory")
    _validate_output_filename(outputs["addon"], "outputs.addon", ".mcaddon")
    _validate_output_filename(outputs["behaviorPack"], "outputs.behaviorPack", ".mcpack")
    _validate_output_filename(outputs["resourcePack"], "outputs.resourcePack", ".mcpack")

    bds = _require_mapping(config["bds"], "bds")
    bds_version = _require_key(bds, "version", "bds.version")
    if not isinstance(bds_version, str) or BDS_VERSION_RE.fullmatch(bds_version) is None:
        raise PackValidationError("bds.version must be a dotted numeric version")

    return config


def serialize_json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def generate_behavior_manifest(config: dict) -> dict:
    bp = config["behaviorPack"]
    rp = config["resourcePack"]
    pack_version = list(config["version"])
    module_version = list(config["moduleVersion"])
    return {
        "format_version": 2,
        "header": {
            "name": bp["name"],
            "description": bp["description"],
            "uuid": bp["uuid"],
            "version": list(pack_version),
            "min_engine_version": list(config["minEngineVersion"]),
        },
        "modules": [
            {
                "type": "data",
                "uuid": bp["dataModuleUuid"],
                "version": list(module_version),
            },
            {
                "type": "script",
                "language": "javascript",
                "uuid": bp["scriptModuleUuid"],
                "version": list(module_version),
                "entry": config["scriptEntry"],
            },
        ],
        "dependencies": [
            {"uuid": rp["uuid"], "version": list(pack_version)},
            {"module_name": "@minecraft/server", "version": config["api"]["server"]},
            {"module_name": "@minecraft/server-ui", "version": config["api"]["serverUi"]},
        ],
    }


def generate_resource_manifest(config: dict) -> dict:
    rp = config["resourcePack"]
    return {
        "format_version": 2,
        "header": {
            "name": rp["name"],
            "description": rp["description"],
            "uuid": rp["uuid"],
            "version": list(config["version"]),
            "min_engine_version": list(config["minEngineVersion"]),
        },
        "modules": [
            {
                "type": "resources",
                "uuid": rp["resourcesModuleUuid"],
                "version": list(config["moduleVersion"]),
            }
        ],
    }


def generate_manifests(config: dict) -> dict:
    return {
        "behavior": generate_behavior_manifest(config),
        "resource": generate_resource_manifest(config),
    }


def _validate_manifest_header(
    manifest: Any,
    kind: str,
    config: dict,
    pack_section: dict,
) -> str:
    if not isinstance(manifest, dict):
        raise PackValidationError(f"{kind} manifest must be a JSON object")
    if manifest.get("format_version") != 2:
        raise PackValidationError(f"{kind} manifest format_version must be 2")
    header = manifest.get("header")
    if not isinstance(header, dict):
        raise PackValidationError(f"{kind} manifest header must be a JSON object")
    for field in ("name", "description", "uuid", "version", "min_engine_version"):
        if field not in header:
            raise PackValidationError(
                f"{kind} manifest header is missing required field: {field}"
            )
    if header["name"] != pack_section["name"]:
        raise PackValidationError(
            f"{kind} manifest header name must equal '{pack_section['name']}'"
        )
    if header["description"] != pack_section["description"]:
        raise PackValidationError(
            f"{kind} manifest header description must equal "
            f"'{pack_section['description']}'"
        )
    header_uuid = _validate_uuid(header["uuid"], f"{kind} manifest header UUID")
    if header_uuid != pack_section["uuid"]:
        raise PackValidationError(
            f"{kind} manifest header UUID must equal config {kind}.uuid"
        )
    header_version = _validate_version_list(
        header["version"], f"{kind} manifest header version"
    )
    if header_version != list(config["version"]):
        raise PackValidationError(
            f"{kind} manifest header version must equal {list(config['version'])}"
        )
    if header["min_engine_version"] != EXPECTED_MIN_ENGINE_VERSION:
        raise PackValidationError(
            f"{kind} manifest min_engine_version must be [1, 21, 90]"
        )
    return header_uuid


def _internal_validate_behavior_manifest(
    manifest: Any,
    config: dict,
    *,
    present_files: set[str] | None = None,
) -> list[str]:
    bp = config["behaviorPack"]
    header_uuid = _validate_manifest_header(manifest, "behaviorPack", config, bp)

    modules = manifest.get("modules")
    if not isinstance(modules, list):
        raise PackValidationError("behaviorPack manifest modules must be a list")
    data_modules = [m for m in modules if isinstance(m, dict) and m.get("type") == "data"]
    script_modules = [m for m in modules if isinstance(m, dict) and m.get("type") == "script"]
    if len(modules) != 2 or len(data_modules) != 1 or len(script_modules) != 1:
        raise PackValidationError(
            "behaviorPack manifest must contain exactly one data module and one script module"
        )

    uuids = [header_uuid]
    expected_module_version = list(config["moduleVersion"])
    for label, module in (("data", data_modules[0]), ("script", script_modules[0])):
        for field in ("uuid", "version"):
            if field not in module:
                raise PackValidationError(
                    f"behaviorPack {label} module is missing required field: {field}"
                )
        module_uuid = _validate_uuid(
            module["uuid"], f"behaviorPack {label} module UUID"
        )
        expected_key = "dataModuleUuid" if label == "data" else "scriptModuleUuid"
        if module_uuid != bp[expected_key]:
            raise PackValidationError(
                f"behaviorPack {label} module UUID must equal config behaviorPack.{expected_key}"
            )
        module_version = _validate_version_list(
            module["version"], f"behaviorPack {label} module version"
        )
        if module_version != expected_module_version:
            raise PackValidationError(
                f"behaviorPack {label} module version must equal {expected_module_version}"
            )
        uuids.append(module_uuid)

    script = script_modules[0]
    if script.get("language") != "javascript":
        raise PackValidationError("behaviorPack script module language must be 'javascript'")
    entry = script.get("entry")
    if not isinstance(entry, str) or not entry:
        raise PackValidationError("behaviorPack script module entry is required")
    _validate_relative_path(entry, "behaviorPack script module entry")
    if not entry.endswith(".js"):
        raise PackValidationError(
            "behaviorPack script module entry must be a relative .js path"
        )
    if present_files is not None and entry not in present_files:
        raise PackValidationError(
            f"Script entry '{entry}' is missing from the behavior pack archive files"
        )

    dependencies = manifest.get("dependencies")
    if not isinstance(dependencies, list):
        raise PackValidationError("behaviorPack manifest dependencies must be a list")
    module_deps = [
        dep for dep in dependencies if isinstance(dep, dict) and "module_name" in dep
    ]
    names = [dep.get("module_name") for dep in module_deps]
    expected_deps = [
        ("@minecraft/server", config["api"]["server"]),
        ("@minecraft/server-ui", config["api"]["serverUi"]),
    ]
    expected_names = [name for name, _ in expected_deps]
    for expected_name in expected_names:
        if expected_name not in names:
            raise PackValidationError(
                f"Missing required script dependency: {expected_name}"
            )
    if names != expected_names:
        raise PackValidationError(
            "behaviorPack manifest must declare exactly @minecraft/server then "
            "@minecraft/server-ui script dependencies"
        )
    for dep, (expected_name, expected_version) in zip(module_deps, expected_deps):
        version = dep.get("version")
        _validate_stable_semver(version, f"Dependency '{expected_name}' version")
        if version != expected_version:
            raise PackValidationError(
                f"Dependency '{expected_name}' version must equal {expected_version} "
                f"(got {version!r})"
            )

    rp_deps = [
        dep
        for dep in dependencies
        if isinstance(dep, dict) and "module_name" not in dep and "uuid" in dep
    ]
    if len(rp_deps) != 1:
        raise PackValidationError(
            "RP dependency missing or duplicated in behaviorPack dependencies"
        )
    rp_dep = rp_deps[0]
    if dependencies[0] is not rp_dep:
        raise PackValidationError(
            "RP dependency must be the first behaviorPack dependency"
        )
    rp_dep_uuid = _validate_uuid(rp_dep.get("uuid"), "RP dependency UUID")
    if rp_dep_uuid != config["resourcePack"]["uuid"]:
        raise PackValidationError(
            "RP dependency mismatch: BP dependency UUID must equal the resource pack header UUID"
        )
    rp_dep_version = _validate_version_list(
        rp_dep.get("version"), "RP dependency version"
    )
    if rp_dep_version != list(config["version"]):
        raise PackValidationError(
            "RP dependency mismatch: BP dependency version must equal the resource pack header version"
        )
    if len(dependencies) != 3:
        raise PackValidationError(
            "behaviorPack manifest dependencies must contain exactly three entries"
        )

    _validate_unique_uuids(uuids, "behaviorPack manifest")
    return uuids


def _internal_validate_resource_manifest(manifest: Any, config: dict) -> list[str]:
    rp = config["resourcePack"]
    header_uuid = _validate_manifest_header(manifest, "resourcePack", config, rp)

    modules = manifest.get("modules")
    if (
        not isinstance(modules, list)
        or len(modules) != 1
        or not isinstance(modules[0], dict)
        or modules[0].get("type") != "resources"
    ):
        raise PackValidationError(
            "resourcePack manifest must contain exactly one resources module"
        )
    module = modules[0]
    for field in ("uuid", "version"):
        if field not in module:
            raise PackValidationError(
                f"resourcePack resources module is missing required field: {field}"
            )
    module_uuid = _validate_uuid(
        module["uuid"], "resourcePack resources module UUID"
    )
    if module_uuid != rp["resourcesModuleUuid"]:
        raise PackValidationError(
            "resourcePack resources module UUID must equal config "
            "resourcePack.resourcesModuleUuid"
        )
    module_version = _validate_version_list(
        module["version"], "resourcePack resources module version"
    )
    if module_version != list(config["moduleVersion"]):
        raise PackValidationError(
            f"resourcePack resources module version must equal {list(config['moduleVersion'])}"
        )

    uuids = [header_uuid, module_uuid]
    _validate_unique_uuids(uuids, "resourcePack manifest")
    return uuids


def validate_behavior_manifest(
    manifest: Any,
    config: dict,
    *,
    present_files: set[str] | None = None,
) -> None:
    _internal_validate_behavior_manifest(
        manifest, config, present_files=present_files
    )


def validate_resource_manifest(manifest: Any, config: dict) -> None:
    _internal_validate_resource_manifest(manifest, config)


def _manifest_uuid_candidates(manifest: Any) -> list[str]:
    if not isinstance(manifest, dict):
        return []
    candidates: list[str] = []
    header = manifest.get("header")
    if isinstance(header, dict) and isinstance(header.get("uuid"), str):
        candidates.append(header["uuid"])
    modules = manifest.get("modules")
    if isinstance(modules, list):
        for module in modules:
            if isinstance(module, dict) and isinstance(module.get("uuid"), str):
                candidates.append(module["uuid"])
    return candidates


def validate_manifests(
    behavior_manifest: Any,
    resource_manifest: Any,
    config: dict,
    *,
    present_behavior_files: set[str] | None = None,
    present_resource_files: set[str] | None = None,
) -> None:
    del present_resource_files  # reserved for future resource-file checks
    # Catch duplicates across both manifests before module-specific errors can
    # mask which UUIDs collide.
    candidates = _manifest_uuid_candidates(behavior_manifest) + _manifest_uuid_candidates(
        resource_manifest
    )
    seen: set[str] = set()
    for candidate in candidates:
        if candidate in seen:
            raise PackValidationError(
                "Duplicate UUID found across pack manifests (manifest UUIDs must be "
                f"unique): {candidate}"
            )
        seen.add(candidate)

    uuids = _internal_validate_behavior_manifest(
        behavior_manifest, config, present_files=present_behavior_files
    )
    uuids.extend(_internal_validate_resource_manifest(resource_manifest, config))
    _validate_unique_uuids(uuids, "pack manifests")



def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def format_sha256_sidecar(filename: str, digest: str) -> str:
    return f"{digest}  {filename}\n"


def _validate_archive_entry_name(name: Any) -> str:
    if not isinstance(name, str) or not name:
        raise PackValidationError(f"Unsafe archive entry path: {name!r}")
    if "\\" in name or name.startswith("/"):
        raise PackValidationError(f"Unsafe archive entry path: {name!r}")
    parts = name.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise PackValidationError(f"Unsafe archive entry path: {name!r}")
    return name


def build_deterministic_zip(entries: Any) -> bytes:
    """Build a byte-deterministic ZIP archive from entries.

    Accepts a mapping or an iterable of (name, payload) pairs. Entry names are
    sorted; metadata is fixed (1980-01-01 00:00:00, mode 0644, Unix creator,
    deflate level 9) so identical inputs yield identical bytes.
    """
    items = list(entries.items()) if isinstance(entries, Mapping) else list(entries)
    normalized: dict[str, bytes] = {}
    for name, payload in items:
        _validate_archive_entry_name(name)
        if name in normalized:
            raise PackValidationError(f"duplicate archive entry: {name}")
        if isinstance(payload, str):
            payload = payload.encode("utf-8")
        elif isinstance(payload, (bytes, bytearray)):
            payload = bytes(payload)
        else:
            raise PackValidationError(f"Archive entry payload must be bytes: {name}")
        normalized[name] = payload

    buffer = io.BytesIO()
    with zipfile.ZipFile(
        buffer, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9
    ) as archive:
        for name in sorted(normalized):
            info = zipfile.ZipInfo(name, date_time=FIXED_ZIP_DATE_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = FIXED_ZIP_EXTERNAL_ATTR
            info.create_system = FIXED_ZIP_CREATE_SYSTEM
            info.internal_attr = 0
            archive.writestr(
                info,
                normalized[name],
                compress_type=zipfile.ZIP_DEFLATED,
                compresslevel=9,
            )
    return buffer.getvalue()


def _open_validated_zip(data: bytes, label: str) -> tuple[zipfile.ZipFile, dict[str, bytes]]:
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise PackValidationError(f"{label} archive is empty or not bytes (zip required)")
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, OSError) as exc:
        raise PackValidationError(f"{label} is not a valid zip archive: {exc}") from exc
    try:
        bad_member = archive.testzip()
        if bad_member is not None:
            raise PackValidationError(
                f"{label} zip integrity check failed at member: {bad_member}"
            )
        names = archive.namelist()
        if len(names) != len(set(names)):
            duplicates = sorted({n for n in names if names.count(n) > 1})
            raise PackValidationError(
                f"{label} zip contains duplicate entry names: {', '.join(duplicates)}"
            )
        contents: dict[str, bytes] = {}
        for name in names:
            _validate_archive_entry_name(name)
            payload = archive.read(name)
            if len(payload) == 0:
                raise PackValidationError(f"{label} zip entry is empty: {name}")
            contents[name] = payload
    except BaseException:
        archive.close()
        raise
    return archive, contents


def _validate_pack_icon(data: bytes, label: str) -> None:
    if len(data) < 33 or data[:8] != PNG_SIGNATURE:
        raise PackValidationError(f"{label} pack icon must be a valid PNG file")
    if data[12:16] != b"IHDR":
        raise PackValidationError(f"{label} pack icon PNG is missing IHDR header")
    width, height = struct.unpack(">II", data[16:24])
    bit_depth = data[24]
    color_type = data[25]
    if width != 128 or height != 128:
        raise PackValidationError(
            f"{label} pack icon PNG must be 128x128 (got {width}x{height})"
        )
    if bit_depth != 8 or color_type != 2:
        raise PackValidationError(
            f"{label} pack icon PNG must be 8-bit RGB (bit depth 8, color type 2)"
        )


def _validate_script_bundle(data: bytes, label: str) -> None:
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise PackValidationError(f"{label} bundled script is not valid UTF-8") from exc
    if BOOT_MARKER not in text:
        raise PackValidationError(
            f"{label} bundled script is missing the PrismSculpt boot marker"
        )
    if "sourceMappingURL" in text or "sourceURL" in text:
        raise PackValidationError(f"{label} bundled script must not contain a source map")
    if re.search(r"node:test|node:assert", text):
        raise PackValidationError(
            f"{label} bundled script must not include test framework imports"
        )
    if re.search(r"(?m)^\s*(?:import|require)\s*.*\bfrom\s*['\"]node:(?:fs|path|child_process|http|https|net)['\"]", text):
        raise PackValidationError(
            f"{label} bundled script must not import Node runtime modules"
        )


def _allowed_addon_entries(config: dict) -> list[str]:
    bp = config["behaviorPack"]["folder"]
    rp = config["resourcePack"]["folder"]
    return [
        f"{bp}/manifest.json",
        f"{bp}/pack_icon.png",
        f"{bp}/{config['scriptEntry']}",
        f"{rp}/manifest.json",
        f"{rp}/pack_icon.png",
    ]


def validate_addon_archive(data: bytes, config: dict) -> None:
    archive, contents = _open_validated_zip(data, ".mcaddon")
    try:
        expected = _allowed_addon_entries(config)
        expected_set = set(expected)
        actual = set(contents)
        unexpected = sorted(actual - expected_set)
        if unexpected:
            raise PackValidationError(
                "Unexpected or forbidden .mcaddon archive entries: "
                + ", ".join(unexpected)
            )
        missing = [name for name in expected if name not in actual]
        if missing:
            raise PackValidationError(
                "Missing required .mcaddon archive entries: " + ", ".join(missing)
            )

        bp_folder = config["behaviorPack"]["folder"]
        rp_folder = config["resourcePack"]["folder"]
        bp_prefix = bp_folder + "/"
        rp_prefix = rp_folder + "/"
        bp_relative = {name[len(bp_prefix):] for name in actual if name.startswith(bp_prefix)}
        rp_relative = {name[len(rp_prefix):] for name in actual if name.startswith(rp_prefix)}

        try:
            behavior_manifest = json.loads(contents[f"{bp_prefix}manifest.json"].decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise PackValidationError(
                f"Invalid JSON in {bp_prefix}manifest.json: {exc}"
            ) from exc
        try:
            resource_manifest = json.loads(contents[f"{rp_prefix}manifest.json"].decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise PackValidationError(
                f"Invalid JSON in {rp_prefix}manifest.json: {exc}"
            ) from exc

        validate_manifests(
            behavior_manifest,
            resource_manifest,
            config,
            present_behavior_files=bp_relative,
            present_resource_files=rp_relative,
        )

        _validate_pack_icon(contents[f"{bp_prefix}pack_icon.png"], "behaviorPack")
        _validate_pack_icon(contents[f"{rp_prefix}pack_icon.png"], "resourcePack")
        _validate_script_bundle(
            contents[f"{bp_prefix}{config['scriptEntry']}"], "behaviorPack"
        )
    finally:
        archive.close()


def validate_mcpack_archive(data: bytes, config: dict, kind: str) -> None:
    if kind not in ("behaviorPack", "resourcePack"):
        raise PackValidationError(
            "kind must be 'behaviorPack' or 'resourcePack' for .mcpack validation"
        )
    archive, contents = _open_validated_zip(data, f"{kind} .mcpack")
    try:
        if kind == "behaviorPack":
            expected = ["manifest.json", "pack_icon.png", config["scriptEntry"]]
        else:
            expected = ["manifest.json", "pack_icon.png"]
        expected_set = set(expected)
        actual = set(contents)
        unexpected = sorted(actual - expected_set)
        if unexpected:
            raise PackValidationError(
                f"Unexpected or forbidden {kind} .mcpack archive entries: "
                + ", ".join(unexpected)
            )
        missing = [name for name in expected if name not in actual]
        if missing:
            raise PackValidationError(
                f"Missing required {kind} .mcpack archive entries: "
                + ", ".join(missing)
            )
        try:
            manifest = json.loads(contents["manifest.json"].decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise PackValidationError(
                f"Invalid JSON in {kind} .mcpack manifest.json: {exc}"
            ) from exc
        if kind == "behaviorPack":
            validate_behavior_manifest(manifest, config, present_files=actual)
            _validate_script_bundle(contents[config["scriptEntry"]], "behaviorPack")
        else:
            validate_resource_manifest(manifest, config)
        _validate_pack_icon(contents["pack_icon.png"], kind)
    finally:
        archive.close()


def _load_json_file(path: Path, label: str) -> Any:
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise PackBuildError(f"Unable to read {label} at {path}: {exc}") from exc
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise PackBuildError(f"{label} at {path} is not valid JSON: {exc}") from exc


def _verify_dependency_pins(root: Path, config: dict) -> None:
    expected_pins = {
        "@minecraft/server": config["api"]["server"],
        "@minecraft/server-ui": config["api"]["serverUi"],
    }
    package_json = _load_json_file(root / "package.json", "package.json")
    if not isinstance(package_json, dict):
        raise PackBuildError("package.json must contain a JSON object")
    dev_dependencies = package_json.get("devDependencies")
    if not isinstance(dev_dependencies, dict):
        raise PackBuildError("package.json is missing devDependencies")
    for name, expected in expected_pins.items():
        actual = dev_dependencies.get(name)
        if actual != expected:
            raise PackBuildError(
                f"package.json devDependencies['{name}'] must equal '{expected}' "
                f"(got {actual!r})"
            )

    lock = _load_json_file(root / "package-lock.json", "package-lock.json")
    if not isinstance(lock, dict):
        raise PackBuildError("package-lock.json must contain a JSON object")
    packages = lock.get("packages")
    if not isinstance(packages, dict):
        raise PackBuildError("package-lock.json is missing packages")
    root_entry = packages.get("")
    if not isinstance(root_entry, dict) or not isinstance(
        root_entry.get("devDependencies"), dict
    ):
        raise PackBuildError("package-lock.json is missing root devDependencies")
    for name, expected in expected_pins.items():
        locked_root = root_entry["devDependencies"].get(name)
        if locked_root != expected:
            raise PackBuildError(
                f"package-lock.json root devDependencies['{name}'] must equal "
                f"'{expected}' (got {locked_root!r})"
            )
        locked_pkg = packages.get(f"node_modules/{name}")
        if not isinstance(locked_pkg, dict) or locked_pkg.get("version") != expected:
            raise PackBuildError(
                f"package-lock.json locked version for '{name}' must equal "
                f"'{expected}'"
            )


def _validate_palette(root: Path) -> dict:
    report_path = root / PALETTE_REPORT_PATH
    report = _load_json_file(report_path, "palette report")
    if not isinstance(report, dict):
        raise PackBuildError("Palette report must be a JSON object")
    if report.get("schemaVersion") != PALETTE_SCHEMA_VERSION:
        raise PackBuildError("Palette report schemaVersion must be '1'")
    entry_count = report.get("entryCount")
    target = report.get("targetEntries")
    shortfall = report.get("shortfall")
    entries = report.get("entries")
    for value, label in ((entry_count, "entryCount"), (target, "targetEntries"), (shortfall, "shortfall")):
        if not _is_int(value) or value < 0:
            raise PackBuildError(f"Palette report {label} must be a non-negative integer")
    if not isinstance(entries, list) or len(entries) != entry_count:
        raise PackBuildError("Palette report entries must match entryCount")
    if entry_count == 0:
        raise PackBuildError("Verified palette must not be empty")
    if target - entry_count != shortfall:
        raise PackBuildError("Palette report shortfall must equal targetEntries - entryCount")
    if report.get("schemaValidationPassed") is not True:
        raise PackBuildError("Palette report must declare schemaValidationPassed")
    if not isinstance(report.get("shortfallReason"), str) or not report["shortfallReason"]:
        raise PackBuildError("Palette report must document a shortfall reason")
    provenance = report.get("provenance")
    if not isinstance(provenance, dict):
        raise PackBuildError("Palette report must include provenance")
    for field in ("source", "url", "version", "extractionDate", "license", "measurementMethod"):
        if not isinstance(provenance.get(field), str) or not provenance[field]:
            raise PackBuildError(f"Palette provenance is missing {field}")

    entries_sha = report.get("entriesSha256")
    file_sha = report.get("fileSha256")
    for value, label in ((entries_sha, "entriesSha256"), (file_sha, "fileSha256")):
        if not isinstance(value, str) or re.fullmatch(r"[0-9a-f]{64}", value) is None:
            raise PackBuildError(f"Palette report {label} must be a lowercase SHA-256")
    file_bytes = report.get("fileBytes")
    if not _is_int(file_bytes) or file_bytes <= 0:
        raise PackBuildError("Palette report fileBytes must be a positive integer")
    output = report.get("output")
    if not isinstance(output, str) or output != "src/color/palette_db.js":
        raise PackBuildError("Palette report output must be src/color/palette_db.js")

    ids: list[str] = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise PackBuildError("Palette entries must be objects")
        entry_id = entry.get("id")
        if not isinstance(entry_id, str) or not entry_id:
            raise PackBuildError("Palette entries must have ids")
        ids.append(entry_id)
    if ids != sorted(ids) or len(set(ids)) != len(ids):
        raise PackBuildError("Palette entry ids must be sorted and unique")

    db_path = root / output
    try:
        db_bytes = db_path.read_bytes()
    except OSError as exc:
        raise PackBuildError(f"Unable to read palette database {db_path}: {exc}") from exc
    if len(db_bytes) != file_bytes:
        raise PackBuildError("Palette database byte size does not match its report")
    if sha256_hex(db_bytes) != file_sha:
        raise PackBuildError("Palette database SHA-256 does not match its report")
    try:
        db_text = db_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise PackBuildError("Palette database must be valid UTF-8") from exc
    if f'PALETTE_SCHEMA_VERSION = "{PALETTE_SCHEMA_VERSION}"' not in db_text:
        raise PackBuildError("Palette database is missing its schema version")
    if f'PALETTE_OUTPUT_SHA256 = "{entries_sha}"' not in db_text:
        raise PackBuildError("Palette database entries hash does not match its report")
    if f'"entryCount":{entry_count}' not in db_text:
        raise PackBuildError("Palette database entry count does not match its report")
    return report


def _validate_palette_bundle(data: bytes, report: dict) -> None:
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise PackValidationError("Bundled script is not valid UTF-8") from exc
    if "PALETTE_METADATA" not in text or "PALETTE_ENTRIES" not in text:
        raise PackValidationError(
            "Bundled script does not embed the verified palette database"
        )
    if f'"entryCount": {report["entryCount"]}' not in text:
        raise PackValidationError(
            "Bundled script palette entry count does not match its report"
        )
    source_version = report["provenance"]["version"]
    if source_version not in text:
        raise PackValidationError(
            "Bundled script palette source version does not match its report"
        )
    first_entry = report["entries"][0] if report["entries"] else None
    if isinstance(first_entry, dict) and isinstance(first_entry.get("id"), str):
        if f'"id": "{first_entry["id"]}"' not in text:
            raise PackValidationError(
                "Bundled script does not contain the first verified palette entry"
            )


def _require_local_binary(root: Path, relative: str) -> Path:
    binary = root / relative
    if not binary.is_file():
        raise PackBuildError(
            f"Required local binary '{relative}' is missing; run 'npm ci' first"
        )
    return binary


def _run_checked(command: list[str], cwd: Path, label: str) -> None:
    try:
        result = subprocess.run(
            command,
            cwd=str(cwd),
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise PackBuildError(f"Failed to execute {label}: {exc}") from exc
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        if len(detail) > 4000:
            detail = detail[:4000] + "... (truncated)"
        raise PackBuildError(
            f"{label} failed with exit code {result.returncode}: {detail}"
        )


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(
        mode="wb",
        prefix=f".{path.name}.",
        suffix=".tmp",
        dir=str(path.parent),
        delete=False,
    )
    temp_path = Path(handle.name)
    try:
        with handle:
            handle.write(data)
        os.replace(temp_path, path)
    except BaseException:
        try:
            temp_path.unlink()
        except OSError:
            pass
        raise


def build_pack(
    mode: str = "preview",
    root: str | os.PathLike[str] = REPO_ROOT,
    config_path: str | os.PathLike[str] | None = None,
) -> dict:
    if mode == "release":
        raise PackBuildError(
            "Release mode is unavailable in Phase 3 preview: the verified palette "
            "is embedded, but release versions, sign-off and distribution "
            "requirements are not documented yet. Use --mode preview."
        )
    if mode != "preview":
        raise PackBuildError(f"Unknown build mode {mode!r}; expected 'preview' or 'release'")

    root_path = Path(root).resolve()
    cfg_path = Path(config_path) if config_path is not None else root_path / "config" / "pack-config.json"
    if not cfg_path.is_absolute():
        cfg_path = root_path / cfg_path
    config = validate_config(load_config(cfg_path))

    palette_report = _validate_palette(root_path)
    _verify_dependency_pins(root_path, config)
    tsc_bin = _require_local_binary(root_path, "node_modules/.bin/tsc")
    esbuild_bin = _require_local_binary(root_path, "node_modules/.bin/esbuild")

    icon_source = root_path / config["packIcon"]
    if not icon_source.is_file():
        raise PackBuildError(f"Pack icon source file is missing: {icon_source}")
    icon_bytes = icon_source.read_bytes()
    _validate_pack_icon(icon_bytes, "source")

    outputs = config["outputs"]
    output_dir = root_path / outputs["directory"]
    bp_folder = config["behaviorPack"]["folder"]
    rp_folder = config["resourcePack"]["folder"]

    with tempfile.TemporaryDirectory(prefix="prismsculpt-build-") as tmp_name:
        staging_root = Path(tmp_name) / "staging"
        bp_dir = staging_root / bp_folder
        rp_dir = staging_root / rp_folder
        bundle_path = bp_dir / config["scriptEntry"]
        bundle_path.parent.mkdir(parents=True, exist_ok=True)
        rp_dir.mkdir(parents=True, exist_ok=True)

        _run_checked([str(tsc_bin), "--noEmit"], root_path, "TypeScript typecheck")
        _run_checked(
            [
                str(esbuild_bin),
                "src/main.ts",
                "--bundle",
                "--format=esm",
                "--platform=neutral",
                "--target=es2020",
                "--external:@minecraft/server",
                "--external:@minecraft/server-ui",
                "--log-level=warning",
                f"--outfile={bundle_path}",
            ],
            root_path,
            "esbuild bundle",
        )
        _validate_palette_bundle(bundle_path.read_bytes(), palette_report)

        manifests = generate_manifests(config)
        (bp_dir / "manifest.json").write_text(
            serialize_json(manifests["behavior"]), encoding="utf-8"
        )
        (rp_dir / "manifest.json").write_text(
            serialize_json(manifests["resource"]), encoding="utf-8"
        )
        shutil.copyfile(icon_source, bp_dir / "pack_icon.png")
        shutil.copyfile(icon_source, rp_dir / "pack_icon.png")

        staged_files = [
            bp_dir / "manifest.json",
            bp_dir / "pack_icon.png",
            bundle_path,
            rp_dir / "manifest.json",
            rp_dir / "pack_icon.png",
        ]
        for staged in staged_files:
            if not staged.is_file():
                raise PackBuildError(f"Staged build file is missing: {staged}")
            if staged.stat().st_size == 0:
                raise PackBuildError(f"Staged build file is empty: {staged}")

        addon_entries: dict[str, bytes] = {}
        bp_entries: dict[str, bytes] = {}
        rp_entries: dict[str, bytes] = {}
        for staged in staged_files:
            relative = staged.relative_to(staging_root).as_posix()
            payload = staged.read_bytes()
            addon_entries[relative] = payload
            if relative.startswith(bp_folder + "/"):
                bp_entries[relative[len(bp_folder) + 1:]] = payload
            elif relative.startswith(rp_folder + "/"):
                rp_entries[relative[len(rp_folder) + 1:]] = payload

        addon_bytes = build_deterministic_zip(addon_entries)
        bp_bytes = build_deterministic_zip(bp_entries)
        rp_bytes = build_deterministic_zip(rp_entries)

    validate_addon_archive(addon_bytes, config)
    validate_mcpack_archive(bp_bytes, config, kind="behaviorPack")
    validate_mcpack_archive(rp_bytes, config, kind="resourcePack")

    addon_digest = sha256_hex(addon_bytes)
    bp_digest = sha256_hex(bp_bytes)
    rp_digest = sha256_hex(rp_bytes)

    artifacts = [
        {"file": outputs["addon"], "size": len(addon_bytes), "sha256": addon_digest},
        {"file": outputs["behaviorPack"], "size": len(bp_bytes), "sha256": bp_digest},
        {"file": outputs["resourcePack"], "size": len(rp_bytes), "sha256": rp_digest},
    ]
    metadata = {
        "product": config["product"],
        "namespace": config["namespace"],
        "mode": mode,
        "packVersion": list(config["version"]),
        "moduleVersion": list(config["moduleVersion"]),
        "apiVersions": {
            "server": config["api"]["server"],
            "serverUi": config["api"]["serverUi"],
        },
        "minEngineVersion": list(config["minEngineVersion"]),
        "palette": {
            "configured": True,
            "entries": palette_report["entryCount"],
            "targetEntries": palette_report["targetEntries"],
            "shortfall": palette_report["shortfall"],
            "schemaVersion": palette_report["schemaVersion"],
            "entriesSha256": palette_report["entriesSha256"],
            "fileSha256": palette_report["fileSha256"],
        },
        "artifacts": artifacts,
    }

    _atomic_write_bytes(output_dir / outputs["addon"], addon_bytes)
    _atomic_write_bytes(output_dir / outputs["behaviorPack"], bp_bytes)
    _atomic_write_bytes(output_dir / outputs["resourcePack"], rp_bytes)
    for artifact in artifacts:
        _atomic_write_bytes(
            output_dir / f"{artifact['file']}.sha256",
            format_sha256_sidecar(artifact["file"], artifact["sha256"]).encode("utf-8"),
        )
    _atomic_write_bytes(
        output_dir / "build-metadata.json",
        serialize_json(metadata).encode("utf-8"),
    )

    return {
        "mode": mode,
        "output": str(output_dir / outputs["addon"]),
        "outputs": {
            "addon": str(output_dir / outputs["addon"]),
            "behaviorPack": str(output_dir / outputs["behaviorPack"]),
            "resourcePack": str(output_dir / outputs["resourcePack"]),
            "metadata": str(output_dir / "build-metadata.json"),
        },
        "size": len(addon_bytes),
        "sha256": addon_digest,
        "artifacts": artifacts,
        "palette": metadata["palette"],
        "packVersion": list(config["version"]),
        "moduleVersion": list(config["moduleVersion"]),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="PrismSculpt deterministic preview build pipeline"
    )
    parser.add_argument(
        "--mode",
        choices=("preview", "release"),
        default="preview",
        help="Build mode (Phase 2 supports only preview until palette/release work)",
    )
    parser.add_argument(
        "--config",
        default="config/pack-config.json",
        help="Path to pack configuration JSON (relative paths resolve from repo root)",
    )
    args = parser.parse_args(argv)
    try:
        summary = build_pack(mode=args.mode, root=REPO_ROOT, config_path=args.config)
    except (PackBuildError, PackValidationError) as exc:
        print(f"PrismSculpt build failed: {exc}", file=sys.stderr)
        return 1

    pack_version = ".".join(str(part) for part in summary["packVersion"])
    module_version = ".".join(str(part) for part in summary["moduleVersion"])
    print(f"Mode: {summary['mode']}")
    print(f"Output: {summary['output']}")
    print(f"Size: {summary['size']} bytes")
    print(f"Pack version: {pack_version}")
    print(f"Module version: {module_version}")
    palette = summary["palette"]
    print(
        f"Palette: {palette['entries']} verified entries "
        f"(target {palette['targetEntries']}, shortfall {palette['shortfall']}) "
        f"schema={palette['schemaVersion']} sha256={palette['entriesSha256']}"
    )
    for artifact in summary["artifacts"]:
        print(f"Artifact: {artifact['file']} ({artifact['size']} bytes) sha256={artifact['sha256']}")
    print(f"SHA-256: {summary['sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
