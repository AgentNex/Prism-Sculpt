#!/usr/bin/env python3
"""Headless Linux BDS smoke runner for the PrismSculpt Phase 1 preview add-on.

The runner downloads Bedrock Dedicated Server (BDS) at runtime from the official
Minecraft download endpoint resolved from the official coarse-grained link list
``https://net-secondary.web.minecraft-services.net/api/v1.0/download/links``.
No BDS binary is committed to this repository. CI uses the official distribution
endpoint and respects Minecraft/BDS distribution terms; non-official mirrors are
never used. This module is standard-library only and never touches the shipped
add-on's offline runtime behavior.

Pipeline:
1. Resolve the official Linux BDS URL for the pinned ``--bds-version`` and
   require HTTPS on an allowed official host with the exact expected filename.
2. Download with a size cap, validate ``zipfile.testzip()`` and required entries,
   and extract safely (rejecting path traversal, absolute paths, and symlinks).
3. Mount the ``.mcaddon`` behavior/resource packs and a fresh disposable world
   under the extracted server directory, patching ``server.properties``.
4. Launch ``./bedrock_server`` in its own process group with stdout+stderr
   captured to ``logs/bds.log``, wait for the ``Server started.`` ready marker,
   collect a short boot window, terminate cleanly (SIGTERM then SIGKILL), and
   inspect the saved log with ``inspect_bds_logs.inspect_text``.

Any failure - including an unsupported platform where the official Linux binary
cannot launch - exits non-zero with a clear message rather than being skipped.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tools.ci.inspect_bds_logs import (  # noqa: E402
    READY_MARKER,
    Finding,
    inspect_text,
)

LINKS_URL = "https://net-secondary.web.minecraft-services.net/api/v1.0/download/links"
LINKS_HOST = "net-secondary.web.minecraft-services.net"
BDS_LINK_KEY = "serverBedrockLinux"
ALLOWED_DOWNLOAD_HOSTS = frozenset({"www.minecraft.net", "minecraft.net"})
BDS_VERSION_RE = re.compile(r"^\d+(?:\.\d+){2,3}$")
BDS_FILENAME_RE = re.compile(r"^bedrock-server-(\d+(?:\.\d+){2,3})\.zip$")
DEFAULT_BDS_VERSION = "1.26.71.1"
MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024
DOWNLOAD_CHUNK_BYTES = 1024 * 1024

REQUIRED_ZIP_ENTRIES = (
    "bedrock_server",
    "server.properties",
    "behavior_packs/",
    "resource_packs/",
)

EXPECTED_SCRIPT_MARKER = "PrismSculpt: initialized"
DEFAULT_EXPECTED_MARKERS = (EXPECTED_SCRIPT_MARKER,)

BP_FOLDER = "PrismSculpt_BP"
RP_FOLDER = "PrismSculpt_RP"
WORLD_NAME = "prismsculpt-smoke"

REQUIRED_SERVER_PROPERTIES: dict[str, str] = {
    "server-name": "PrismSculpt Smoke",
    "gamemode": "creative",
    "difficulty": "peaceful",
    "allow-cheats": "true",
    "online-mode": "false",
    "level-name": WORLD_NAME,
    "server-port": "19132",
    "server-portv6": "19133",
    "view-distance": "4",
    "tick-distance": "4",
    "max-threads": "1",
    "allow-list": "false",
    "enable-lan-visibility": "false",
    "content-log-file-enabled": "true",
    "content-log-console-output-enabled": "true",
}


class BdsSmokeError(RuntimeError):
    """Raised when BDS smoke setup, validation, or extraction cannot proceed."""


@dataclass
class ProcessResult:
    ok: bool
    ready_seen: bool
    timed_out: bool
    exit_code: int | None
    findings: list[Finding] = field(default_factory=list)
    missing_markers: list[str] = field(default_factory=list)
    log_path: str = ""
    message: str = ""
    forced_kill: bool = False


def validate_bds_version(bds_version: str) -> str:
    if not isinstance(bds_version, str) or BDS_VERSION_RE.fullmatch(bds_version) is None:
        raise BdsSmokeError(
            f"Invalid BDS version {bds_version!r}: version must be an exact dotted "
            f"numeric version such as {DEFAULT_BDS_VERSION} (no prerelease suffix)"
        )
    return bds_version


def _extract_linux_url(payload: Any) -> str:
    if isinstance(payload, dict):
        direct = payload.get(BDS_LINK_KEY)
        if isinstance(direct, str) and direct:
            return direct
        for container_key in ("result", "links", "data"):
            if container_key in payload:
                try:
                    return _extract_linux_url(payload[container_key])
                except BdsSmokeError:
                    pass
        entry_type = (
            payload.get("downloadType")
            or payload.get("type")
            or payload.get("id")
            or payload.get("name")
        )
        if entry_type == BDS_LINK_KEY:
            for key in ("downloadUrl", "download_url", "url", "link", "href"):
                value = payload.get(key)
                if isinstance(value, str) and value:
                    return value
        raise BdsSmokeError(
            "serverBedrockLinux download link not found in official link list"
        )
    if isinstance(payload, list):
        for item in payload:
            try:
                return _extract_linux_url(item)
            except BdsSmokeError:
                continue
    raise BdsSmokeError(
        "serverBedrockLinux download link not found in official link list"
    )


def _validate_official_download_url(url: str, expected_version: str | None = None) -> str:
    if not isinstance(url, str) or not url:
        raise BdsSmokeError("Official BDS download URL is missing")
    parts = urllib.parse.urlsplit(url)
    if parts.scheme.lower() != "https":
        raise BdsSmokeError(f"Official BDS download URL must use HTTPS: {url}")
    if parts.username is not None or parts.password is not None:
        raise BdsSmokeError("Official BDS download URL must not contain credentials")
    try:
        port = parts.port
    except ValueError as exc:
        raise BdsSmokeError(f"Official BDS download URL has an invalid port: {url}") from exc
    if port not in (None, 443):
        raise BdsSmokeError(f"Official BDS download URL has an unexpected port: {url}")
    host = (parts.hostname or "").lower()
    if host not in ALLOWED_DOWNLOAD_HOSTS:
        raise BdsSmokeError(
            f"Official BDS download URL host {host!r} is not allowed; expected "
            "www.minecraft.net or minecraft.net"
        )
    if parts.query or parts.fragment:
        raise BdsSmokeError(
            "Official BDS download URL must not include a query string or fragment"
        )
    filename = parts.path.rsplit("/", 1)[-1]
    match = BDS_FILENAME_RE.fullmatch(filename)
    if match is None or not parts.path.endswith("/" + filename):
        raise BdsSmokeError(
            f"Official BDS download URL path must end with /bedrock-server-"
            f"{expected_version or '<version>'}.zip: {url}"
        )
    found_version = match.group(1)
    if expected_version is not None and found_version != expected_version:
        raise BdsSmokeError(
            f"Official BDS download URL version {found_version} does not match "
            f"pinned version {expected_version}: {url}"
        )
    return found_version


def select_official_linux_url(links_payload: Any, bds_version: str) -> str:
    """Pick and validate the official Linux BDS URL for the pinned version."""
    version = validate_bds_version(bds_version)
    url = _extract_linux_url(links_payload)
    _validate_official_download_url(url, version)
    return url


def fetch_official_links(url: str = LINKS_URL, timeout: float = 30.0) -> Any:
    parsed = urllib.parse.urlsplit(url)
    if (
        parsed.scheme != "https"
        or (parsed.hostname or "").lower() != LINKS_HOST
        or parsed.path != "/api/v1.0/download/links"
    ):
        raise BdsSmokeError(f"Refusing non-official BDS links endpoint: {url}")
    request = urllib.request.Request(
        url, headers={"User-Agent": "PrismSculpt-CI/0.1"}
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            payload = response.read(2 * 1024 * 1024)
    except (urllib.error.URLError, OSError) as exc:
        raise BdsSmokeError(f"Failed to fetch official BDS links: {exc}") from exc
    try:
        return json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise BdsSmokeError(f"Official BDS links payload is not valid JSON: {exc}") from exc


def download_bds_zip(
    url: str,
    destination: str | os.PathLike[str],
    *,
    max_bytes: int = MAX_DOWNLOAD_BYTES,
    timeout: float = 60.0,
) -> Path:
    _validate_official_download_url(url)
    destination_path = Path(destination)
    destination_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = destination_path.with_name(f".{destination_path.name}.part")
    request = urllib.request.Request(
        url, headers={"User-Agent": "PrismSculpt-CI/0.1"}
    )
    total = 0
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            with open(temp_path, "wb") as handle:
                while True:
                    chunk = response.read(DOWNLOAD_CHUNK_BYTES)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_bytes:
                        raise BdsSmokeError(
                            f"BDS download exceeds size cap of {max_bytes} bytes"
                        )
                    handle.write(chunk)
        if total == 0:
            raise BdsSmokeError("BDS download returned an empty file")
        os.replace(temp_path, destination_path)
    except (urllib.error.URLError, OSError) as exc:
        try:
            temp_path.unlink()
        except OSError:
            pass
        if isinstance(exc, BdsSmokeError):
            raise
        raise BdsSmokeError(f"Failed to download BDS archive: {exc}") from exc
    except BaseException:
        try:
            temp_path.unlink()
        except OSError:
            pass
        raise
    return destination_path


def _member_is_symlink(info: zipfile.ZipInfo) -> bool:
    mode = (info.external_attr >> 16) & 0xFFFF
    return stat.S_ISLNK(mode)


def _open_validated_bds_zip(
    zip_path: str | os.PathLike[str],
    required_entries: Sequence[str] = REQUIRED_ZIP_ENTRIES,
) -> zipfile.ZipFile:
    path = Path(zip_path)
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise BdsSmokeError(f"Unable to open BDS zip archive {path}: {exc}") from exc
    try:
        try:
            bad_member = archive.testzip()
        except (OSError, zipfile.BadZipFile, RuntimeError) as exc:
            raise BdsSmokeError(
                f"BDS zip archive {path} integrity check failed: {exc}"
            ) from exc
        if bad_member is not None:
            raise BdsSmokeError(
                f"BDS zip archive integrity check failed at member: {bad_member}"
            )
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise BdsSmokeError("BDS zip archive contains duplicate entry names")
        for required in required_entries:
            if required.endswith("/"):
                present = any(
                    name == required or name.startswith(required) for name in names
                )
            else:
                present = required in names
            if not present:
                raise BdsSmokeError(
                    f"BDS zip is missing required entry: {required}"
                )
    except BaseException:
        archive.close()
        raise
    return archive


def _safe_zip_target(destination: Path, name: str) -> Path:
    if "\x00" in name:
        raise BdsSmokeError(f"unsafe zip entry path (NUL byte): {name!r}")
    if "\\" in name:
        raise BdsSmokeError(f"unsafe zip entry path (backslash): {name!r}")
    if name.startswith("/") or re.match(r"^[A-Za-z]:", name):
        raise BdsSmokeError(f"unsafe zip entry path (absolute path): {name!r}")
    stripped = name[:-1] if name.endswith("/") else name
    if not stripped:
        raise BdsSmokeError(f"unsafe zip entry path (empty): {name!r}")
    parts = stripped.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise BdsSmokeError(f"unsafe zip entry path (traversal): {name!r}")
    root = destination.resolve()
    target = (root / stripped).resolve()
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise BdsSmokeError(
            f"unsafe zip entry path (escapes destination): {name!r}"
        ) from exc
    return target


def safe_extract_zip(
    zip_path: str | os.PathLike[str],
    destination: str | os.PathLike[str],
    required_entries: Sequence[str] = REQUIRED_ZIP_ENTRIES,
) -> None:
    """Validate and extract a zip while rejecting traversal, absolute, and symlink entries."""
    destination_path = Path(destination)
    destination_path.mkdir(parents=True, exist_ok=True)
    archive = _open_validated_bds_zip(zip_path, required_entries)
    try:
        for info in archive.infolist():
            if _member_is_symlink(info):
                raise BdsSmokeError(
                    f"Refusing to extract symlink from zip archive: {info.filename}"
                )
            target = _safe_zip_target(destination_path, info.filename)
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, open(target, "wb") as output:
                shutil.copyfileobj(source, output)
            if info.filename == "bedrock_server":
                target.chmod(0o755)
    finally:
        archive.close()


def _load_manifest_from_zip(archive: zipfile.ZipFile, name: str) -> Any:
    try:
        raw = archive.read(name).decode("utf-8")
    except KeyError as exc:
        raise BdsSmokeError(f"Addon is missing required manifest: {name}") from exc
    except UnicodeDecodeError as exc:
        raise BdsSmokeError(f"Addon manifest {name} is not valid UTF-8: {exc}") from exc
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise BdsSmokeError(f"Addon manifest {name} is not valid JSON: {exc}") from exc


def _manifest_pack_identity(manifest: Any, label: str) -> tuple[str, list[int]]:
    if not isinstance(manifest, dict):
        raise BdsSmokeError(f"{label} manifest must be a JSON object")
    if manifest.get("format_version") != 2:
        raise BdsSmokeError(f"{label} manifest format_version must be 2")
    header = manifest.get("header")
    if not isinstance(header, dict):
        raise BdsSmokeError(f"{label} manifest is missing a header object")
    pack_uuid = header.get("uuid")
    if not isinstance(pack_uuid, str) or not pack_uuid:
        raise BdsSmokeError(f"{label} manifest header uuid is missing")
    try:
        parsed_uuid = uuid.UUID(pack_uuid)
    except (ValueError, AttributeError, TypeError) as exc:
        raise BdsSmokeError(f"{label} manifest header uuid is invalid: {pack_uuid!r}") from exc
    if str(parsed_uuid) != pack_uuid:
        raise BdsSmokeError(
            f"{label} manifest header uuid must be canonical lowercase: {pack_uuid!r}"
        )
    version = header.get("version")
    if (
        not isinstance(version, list)
        or len(version) != 3
        or any(
            not isinstance(part, int) or isinstance(part, bool) or part < 0
            for part in version
        )
    ):
        raise BdsSmokeError(f"{label} manifest header version is invalid: {version!r}")
    return pack_uuid, list(version)


def _patch_server_properties(
    existing_text: str, overrides: dict[str, str]
) -> str:
    lines = existing_text.splitlines()
    patched: list[str] = []
    seen: set[str] = set()
    for line in lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in overrides:
                if key in seen:
                    continue
                patched.append(f"{key}={overrides[key]}")
                seen.add(key)
                continue
        patched.append(line)
    for key, value in overrides.items():
        if key not in seen:
            patched.append(f"{key}={value}")
    return "\n".join(patched) + "\n"


def mount_addon(
    addon_path: str | os.PathLike[str],
    server_dir: str | os.PathLike[str],
) -> dict[str, Any]:
    """Mount the addon's BP/RP and a fresh smoke world into an extracted BDS dir."""
    addon_file = Path(addon_path)
    server_root = Path(server_dir)
    if not addon_file.is_file():
        raise BdsSmokeError(f"Addon file not found: {addon_file}")
    try:
        archive = zipfile.ZipFile(addon_file)
    except (OSError, zipfile.BadZipFile) as exc:
        raise BdsSmokeError(
            f"Unable to open addon archive {addon_file} as zip: {exc}"
        ) from exc
    try:
        bad_member = archive.testzip()
        if bad_member is not None:
            raise BdsSmokeError(
                f"Addon archive integrity check failed at member: {bad_member}"
            )
        names = archive.namelist()
        bp_manifest_name = f"{BP_FOLDER}/manifest.json"
        rp_manifest_name = f"{RP_FOLDER}/manifest.json"
        missing_manifests = [
            name for name in (bp_manifest_name, rp_manifest_name) if name not in names
        ]
        if missing_manifests:
            raise BdsSmokeError(
                "Addon is missing required manifest(s): " + ", ".join(missing_manifests)
            )
        bp_manifest = _load_manifest_from_zip(archive, bp_manifest_name)
        rp_manifest = _load_manifest_from_zip(archive, rp_manifest_name)
        bp_uuid, bp_version = _manifest_pack_identity(bp_manifest, "behaviorPack")
        rp_uuid, rp_version = _manifest_pack_identity(rp_manifest, "resourcePack")

        bp_target_root = server_root / "behavior_packs" / BP_FOLDER
        rp_target_root = server_root / "resource_packs" / RP_FOLDER
        for root in (bp_target_root, rp_target_root):
            if root.exists():
                shutil.rmtree(root)
            root.mkdir(parents=True, exist_ok=True)

        for info in archive.infolist():
            name = info.filename
            if info.is_dir():
                continue
            if _member_is_symlink(info):
                raise BdsSmokeError(
                    f"Refusing to extract symlink from addon archive: {name}"
                )
            if name.startswith(BP_FOLDER + "/"):
                relative = name[len(BP_FOLDER) + 1:]
                target_root = bp_target_root
            elif name.startswith(RP_FOLDER + "/"):
                relative = name[len(RP_FOLDER) + 1:]
                target_root = rp_target_root
            else:
                continue
            if not relative:
                continue
            target = _safe_zip_target(target_root, relative)
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, open(target, "wb") as output:
                shutil.copyfileobj(source, output)
    finally:
        archive.close()

    world_dir = server_root / "worlds" / WORLD_NAME
    if world_dir.exists():
        shutil.rmtree(world_dir)
    world_dir.mkdir(parents=True, exist_ok=True)
    (world_dir / "levelname.txt").write_text("PrismSculpt Smoke\n", encoding="utf-8")
    (world_dir / "world_behavior_packs.json").write_text(
        json.dumps([{"pack_id": bp_uuid, "version": bp_version}], indent=2) + "\n",
        encoding="utf-8",
    )
    (world_dir / "world_resource_packs.json").write_text(
        json.dumps([{"pack_id": rp_uuid, "version": rp_version}], indent=2) + "\n",
        encoding="utf-8",
    )

    properties_path = server_root / "server.properties"
    existing_properties = (
        properties_path.read_text(encoding="utf-8")
        if properties_path.is_file()
        else ""
    )
    properties_path.write_text(
        _patch_server_properties(existing_properties, REQUIRED_SERVER_PROPERTIES),
        encoding="utf-8",
    )

    return {
        "bp_uuid": bp_uuid,
        "rp_uuid": rp_uuid,
        "bp_version": bp_version,
        "rp_version": rp_version,
        "world_dir": world_dir,
        "bp_dir": bp_target_root,
        "rp_dir": rp_target_root,
        "server_properties": properties_path,
    }


def _read_log_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _copy_content_logs(server_root: Path, logs_root: Path) -> None:
    """Copy BDS content-log files into the uploaded logs directory."""
    for content_log in sorted(server_root.glob("ContentLog*.txt")):
        if content_log.is_file():
            try:
                shutil.copy2(content_log, logs_root / content_log.name)
            except OSError:
                pass


def _terminate_process_group(process: subprocess.Popen, grace: float = 5.0) -> bool:
    """Terminate the process group; returns True if SIGKILL escalation was needed."""
    if process.poll() is not None:
        return False
    try:
        pgid = os.getpgid(process.pid)
    except ProcessLookupError:
        return False
    try:
        os.killpg(pgid, signal.SIGTERM)
    except ProcessLookupError:
        return False
    try:
        process.wait(timeout=grace)
        return False
    except subprocess.TimeoutExpired:
        try:
            os.killpg(pgid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        try:
            process.wait(timeout=grace)
        except subprocess.TimeoutExpired:
            pass
        return True


def run_bds_process(
    server_dir: str | os.PathLike[str],
    logs_dir: str | os.PathLike[str],
    *,
    binary: str | os.PathLike[str] | None = None,
    ready_timeout: float = 120.0,
    boot_window: float = 5.0,
    expected_markers: Sequence[str] = DEFAULT_EXPECTED_MARKERS,
) -> ProcessResult:
    """Launch BDS, wait for readiness, terminate cleanly, and inspect the raw log."""
    server_root = Path(server_dir).resolve()
    logs_root = Path(logs_dir).resolve()
    logs_root.mkdir(parents=True, exist_ok=True)
    log_path = logs_root / "bds.log"
    binary_path = (
        Path(binary).resolve() if binary is not None else server_root / "bedrock_server"
    )
    expected = tuple(expected_markers)

    if not binary_path.is_file():
        message = (
            f"Unable to launch BDS binary: binary not found at {binary_path}. "
            "BDS requires the official Linux x86_64 bedrock_server executable."
        )
        log_path.write_text(f"[runner] {message}\n", encoding="utf-8")
        return ProcessResult(
            ok=False,
            ready_seen=False,
            timed_out=False,
            exit_code=None,
            findings=[Finding(line=None, code="launch_error", message=message)],
            missing_markers=list(expected),
            log_path=str(log_path),
            message=message,
        )

    environment = os.environ.copy()
    environment["LD_LIBRARY_PATH"] = "."
    log_handle = open(log_path, "wb")
    try:
        process = subprocess.Popen(
            [str(binary_path)],
            cwd=str(server_root),
            stdin=subprocess.DEVNULL,
            stdout=log_handle,
            stderr=subprocess.STDOUT,
            env=environment,
            start_new_session=True,
        )
    except OSError as exc:
        message = (
            f"Unable to launch BDS binary {binary_path}: {exc}. "
            "BDS requires a supported Linux x86_64 environment with its shared "
            "libraries; Termux/Android and other unsupported platforms must fail "
            "clearly rather than skip."
        )
        try:
            log_handle.write((message + "\n").encode("utf-8"))
            log_handle.flush()
        finally:
            log_handle.close()
        return ProcessResult(
            ok=False,
            ready_seen=False,
            timed_out=False,
            exit_code=None,
            findings=[Finding(line=None, code="launch_error", message=message)],
            missing_markers=list(expected),
            log_path=str(log_path),
            message=message,
        )
    finally:
        if not log_handle.closed:
            log_handle.close()

    ready_seen = False
    timed_out = False
    exited_before_ready = False
    exited_on_its_own = False
    exit_code: int | None = None
    forced_kill = False

    ready_deadline = time.monotonic() + max(0.0, ready_timeout)
    while True:
        text = _read_log_text(log_path)
        if READY_MARKER in text:
            ready_seen = True
            break
        return_code = process.poll()
        if return_code is not None:
            final_text = _read_log_text(log_path)
            if READY_MARKER in final_text:
                ready_seen = True
                exit_code = return_code
                exited_on_its_own = True
            else:
                exited_before_ready = True
                exit_code = return_code
                exited_on_its_own = True
            break
        if time.monotonic() >= ready_deadline:
            timed_out = True
            break
        time.sleep(0.05)

    if ready_seen and not exited_on_its_own:
        boot_deadline = time.monotonic() + max(0.0, boot_window)
        while time.monotonic() < boot_deadline:
            return_code = process.poll()
            if return_code is not None:
                exit_code = return_code
                exited_on_its_own = True
                break
            time.sleep(0.05)

    if not exited_on_its_own and process.poll() is None:
        forced_kill = _terminate_process_group(process)
        exit_code = process.returncode
    elif exit_code is None:
        exit_code = process.returncode

    _copy_content_logs(server_root, logs_root)
    log_text = _read_log_text(log_path)
    inspection = inspect_text(log_text, expected)
    findings: list[Finding] = list(inspection.findings)
    missing_markers = list(inspection.missing_markers)
    failure_reasons: list[str] = []

    if exited_before_ready:
        reason = f"BDS process exited before ready with exit code {exit_code}"
        failure_reasons.append(reason)
        findings.append(Finding(line=None, code="process_error", message=reason))
    if timed_out:
        reason = (
            f"Timed out after {ready_timeout:.1f}s waiting for ready marker "
            f"{READY_MARKER!r}"
        )
        failure_reasons.append(reason)
        findings.append(Finding(line=None, code="timeout", message=reason))
    if exited_on_its_own and exit_code not in (None, 0):
        reason = f"BDS exited with non-zero exit code {exit_code}"
        failure_reasons.append(reason)
        findings.append(Finding(line=None, code="process_error", message=reason))
    if forced_kill:
        reason = "BDS did not terminate after SIGTERM; escalated to SIGKILL"
        failure_reasons.append(reason)
        findings.append(Finding(line=None, code="process_error", message=reason))

    ok = (
        ready_seen
        and not timed_out
        and not exited_before_ready
        and not forced_kill
        and not (exited_on_its_own and exit_code not in (None, 0))
        and not findings
        and not missing_markers
    )
    if ok:
        message = (
            "BDS smoke passed: ready marker observed and expected PrismSculpt "
            "marker verified"
        )
    elif failure_reasons:
        message = "; ".join(failure_reasons)
    elif missing_markers:
        message = "Log inspection failed: missing expected marker(s): " + ", ".join(
            missing_markers
        )
    else:
        message = "Log inspection reported failure findings"

    return ProcessResult(
        ok=ok,
        ready_seen=ready_seen,
        timed_out=timed_out,
        exit_code=exit_code,
        findings=findings,
        missing_markers=missing_markers,
        log_path=str(log_path),
        message=message,
        forced_kill=forced_kill,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run the PrismSculpt BDS smoke test using official Linux BDS"
    )
    parser.add_argument(
        "--addon",
        default="dist/PrismSculpt.mcaddon",
        help="Path to the built PrismSculpt .mcaddon",
    )
    parser.add_argument(
        "--bds-version",
        default=DEFAULT_BDS_VERSION,
        help=f"Pinned exact BDS version (default {DEFAULT_BDS_VERSION})",
    )
    parser.add_argument(
        "--workdir",
        default="build/bds",
        help="Working directory for the downloaded/extracted BDS server",
    )
    parser.add_argument(
        "--logs-dir",
        default="build/bds-logs",
        help="Directory for raw BDS logs",
    )
    parser.add_argument(
        "--ready-timeout",
        type=float,
        default=120.0,
        help="Seconds to wait for the Server started. ready marker",
    )
    parser.add_argument(
        "--boot-window",
        type=float,
        default=5.0,
        help="Seconds to collect script output after the server is ready",
    )
    parser.add_argument(
        "--binary",
        default=None,
        help="Optional override path to the bedrock_server executable (tests)",
    )
    args = parser.parse_args(argv)

    try:
        version = validate_bds_version(args.bds_version)
    except BdsSmokeError as exc:
        print(f"BDS smoke setup failed: {exc}", file=sys.stderr)
        return 1
    if args.ready_timeout <= 0 or args.boot_window < 0:
        print(
            "BDS smoke setup failed: --ready-timeout must be > 0 and "
            "--boot-window must be >= 0",
            file=sys.stderr,
        )
        return 1

    addon_path = Path(args.addon).resolve()
    if not addon_path.is_file():
        print(
            f"BDS smoke setup failed: addon file not found: {addon_path}",
            file=sys.stderr,
        )
        return 1

    workdir = Path(args.workdir).resolve()
    logs_dir = Path(args.logs_dir).resolve()
    try:
        workdir.mkdir(parents=True, exist_ok=True)
        logs_dir.mkdir(parents=True, exist_ok=True)
        links_payload = fetch_official_links()
        download_url = select_official_linux_url(links_payload, version)
        zip_path = workdir / f"bedrock-server-{version}.zip"
        download_bds_zip(download_url, zip_path)
        server_dir = workdir / "server"
        if server_dir.exists():
            shutil.rmtree(server_dir)
        safe_extract_zip(zip_path, server_dir)
        mount_info = mount_addon(addon_path, server_dir)
        binary = Path(args.binary).resolve() if args.binary else server_dir / "bedrock_server"
        result = run_bds_process(
            server_dir,
            logs_dir,
            binary=binary,
            ready_timeout=args.ready_timeout,
            boot_window=args.boot_window,
        )
    except (BdsSmokeError, OSError) as exc:
        print(f"BDS smoke setup failed: {exc}", file=sys.stderr)
        return 1

    print(f"BDS smoke: {'PASS' if result.ok else 'FAIL'}")
    print(f"Log: {result.log_path}")
    print(f"World: {mount_info['world_dir']}")
    print(f"Message: {result.message}")
    for finding in result.findings:
        print(f"  {finding.format()}")
    if result.missing_markers:
        print("Missing markers: " + ", ".join(result.missing_markers))
    return 0 if result.ok else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
