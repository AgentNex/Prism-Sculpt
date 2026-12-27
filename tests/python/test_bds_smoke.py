import json
import stat
import sys
import zipfile
from pathlib import Path

import pytest

import build_pack
from tools.ci import run_bds_smoke

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = REPO_ROOT / "config" / "pack-config.json"
ICON_PATH = REPO_ROOT / "assets" / "pack_icon.png"
PINNED_VERSION = "1.26.71.1"
OFFICIAL_URL = (
    "https://www.minecraft.net/bedrockdedicatedserver/bin-linux/"
    "bedrock-server-1.26.71.1.zip"
)

REQUIRED_PROPERTIES = {
    "server-name": "PrismSculpt Smoke",
    "gamemode": "creative",
    "difficulty": "peaceful",
    "allow-cheats": "true",
    "online-mode": "false",
    "level-name": "prismsculpt-smoke",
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


def make_addon(tmp_path):
    config = build_pack.validate_config(
        json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    )
    manifests = build_pack.generate_manifests(config)
    icon = ICON_PATH.read_bytes()
    bundle = (
        'import { system } from "@minecraft/server";\n'
        'console.info("PrismSculpt: initialized phase=2 preview");\n'
    ).encode("utf-8")
    entries = {
        "PrismSculpt_BP/manifest.json": build_pack.serialize_json(
            manifests["behavior"]
        ).encode("utf-8"),
        "PrismSculpt_BP/pack_icon.png": icon,
        "PrismSculpt_BP/scripts/main.js": bundle,
        "PrismSculpt_RP/manifest.json": build_pack.serialize_json(
            manifests["resource"]
        ).encode("utf-8"),
        "PrismSculpt_RP/pack_icon.png": icon,
    }
    addon_path = tmp_path / "PrismSculpt.mcaddon"
    addon_path.write_bytes(build_pack.build_deterministic_zip(entries))
    return addon_path, config


def write_fake_binary(directory, body, name="bedrock_server"):
    binary = directory / name
    binary.write_text(f"#!{sys.executable}\n{body}", encoding="utf-8")
    binary.chmod(binary.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return binary


def test_select_official_linux_url_accepts_official_urls_and_payload_shapes():
    flat = {"serverBedrockLinux": OFFICIAL_URL}
    assert run_bds_smoke.select_official_linux_url(flat, PINNED_VERSION) == OFFICIAL_URL

    nested = {
        "result": {
            "links": [
                {
                    "downloadType": "serverWindows",
                    "downloadUrl": "https://www.minecraft.net/windows.zip",
                },
                {
                    "downloadType": "serverBedrockLinux",
                    "downloadUrl": OFFICIAL_URL,
                },
            ]
        }
    }
    assert run_bds_smoke.select_official_linux_url(nested, PINNED_VERSION) == OFFICIAL_URL

    bare_host = OFFICIAL_URL.replace("https://www.minecraft.net", "https://minecraft.net")
    assert (
        run_bds_smoke.select_official_linux_url(
            {"serverBedrockLinux": bare_host}, PINNED_VERSION
        )
        == bare_host
    )


@pytest.mark.parametrize(
    "bad_url",
    [
        "http://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip",
        "https://example.com/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip",
        "https://www.minecraft.net.evil.example/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip",
        "https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.0.zip",
        "https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.71.1.zip/extra",
        "https://www.minecraft.net/bedrockdedicatedserver/bin-linux/other.zip",
        "file:///tmp/bedrock-server-1.26.71.1.zip",
    ],
)
def test_select_official_linux_url_rejects_unofficial_or_mismatched_urls(bad_url):
    with pytest.raises(run_bds_smoke.BdsSmokeError):
        run_bds_smoke.select_official_linux_url(
            {"serverBedrockLinux": bad_url}, PINNED_VERSION
        )


def test_select_official_linux_url_rejects_missing_link_and_bad_version():
    with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"serverBedrockLinux"):
        run_bds_smoke.select_official_linux_url({"serverWindows": "x"}, PINNED_VERSION)
    for bad_version in ("1.26", "1.26.71.1-beta", "../1.26.71.1", "1.26.71.1.2.3"):
        with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"version"):
            run_bds_smoke.select_official_linux_url(
                {"serverBedrockLinux": OFFICIAL_URL}, bad_version
            )


def make_zip(path, entries):
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, payload in entries.items():
            if isinstance(payload, zipfile.ZipInfo):
                zf.writestr(payload, b"")
            else:
                zf.writestr(name, payload)


def test_safe_extract_zip_extracts_valid_bds_archive(tmp_path):
    archive = tmp_path / "bds.zip"
    make_zip(
        archive,
        {
            "bedrock_server": b"binary",
            "server.properties": b"server-name=Bedrock\n",
            "behavior_packs/vanilla/pack_manifest.json": b"{}",
            "resource_packs/vanilla/pack_manifest.json": b"{}",
        },
    )
    destination = tmp_path / "server"
    run_bds_smoke.safe_extract_zip(archive, destination)
    assert (destination / "bedrock_server").read_bytes() == b"binary"
    assert (destination / "server.properties").is_file()
    assert (destination / "behavior_packs" / "vanilla" / "pack_manifest.json").is_file()
    assert (destination / "resource_packs" / "vanilla" / "pack_manifest.json").is_file()


@pytest.mark.parametrize(
    "bad_name",
    ["../evil", "/absolute.txt", "behavior_packs/../../evil", "..\\evil", "a/../../evil"],
)
def test_safe_extract_zip_rejects_traversal_and_absolute_paths(tmp_path, bad_name):
    archive = tmp_path / "bad.zip"
    make_zip(
        archive,
        {
            "bedrock_server": b"binary",
            "server.properties": b"",
            "behavior_packs/vanilla/x": b"{}",
            "resource_packs/vanilla/x": b"{}",
            bad_name: b"evil",
        },
    )
    destination = tmp_path / "server"
    with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"(?i)unsafe|absolute|traversal"):
        run_bds_smoke.safe_extract_zip(archive, destination)
    assert not (tmp_path / "evil").exists()


def test_safe_extract_zip_rejects_symlinks_and_missing_required_entries(tmp_path):
    archive = tmp_path / "symlink.zip"
    with zipfile.ZipFile(archive, "w") as zf:
        zf.writestr("bedrock_server", b"binary")
        zf.writestr("server.properties", b"")
        zf.writestr("behavior_packs/vanilla/x", b"{}")
        zf.writestr("resource_packs/vanilla/x", b"{}")
        link = zipfile.ZipInfo("link-to-etc")
        link.external_attr = 0o120777 << 16
        zf.writestr(link, b"/etc/passwd")
    with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"(?i)symlink"):
        run_bds_smoke.safe_extract_zip(archive, tmp_path / "server")

    missing = tmp_path / "missing.zip"
    make_zip(
        missing,
        {
            "bedrock_server": b"binary",
            "behavior_packs/vanilla/x": b"{}",
            "resource_packs/vanilla/x": b"{}",
        },
    )
    with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"(?i)missing required"):
        run_bds_smoke.safe_extract_zip(missing, tmp_path / "server2")


def test_safe_extract_zip_rejects_corrupt_archive(tmp_path):
    archive = tmp_path / "corrupt.zip"
    archive.write_bytes(b"not a zip file")
    with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"(?i)zip"):
        run_bds_smoke.safe_extract_zip(archive, tmp_path / "server")


def test_mount_addon_creates_fresh_world_and_copies_packs(tmp_path):
    addon_path, config = make_addon(tmp_path)
    server_dir = tmp_path / "server"
    (server_dir / "behavior_packs" / "vanilla").mkdir(parents=True)
    (server_dir / "resource_packs" / "vanilla").mkdir(parents=True)
    (server_dir / "behavior_packs" / "vanilla" / "keep.txt").write_text("keep")
    (server_dir / "resource_packs" / "vanilla" / "keep.txt").write_text("keep")
    (server_dir / "server.properties").write_text(
        "# server defaults\nfoo=bar\nserver-port=9999\n", encoding="utf-8"
    )
    stale_world = server_dir / "worlds" / "prismsculpt-smoke"
    stale_world.mkdir(parents=True)
    (stale_world / "stale.txt").write_text("stale")

    result = run_bds_smoke.mount_addon(addon_path, server_dir)

    assert result["bp_uuid"] == config["behaviorPack"]["uuid"]
    assert result["rp_uuid"] == config["resourcePack"]["uuid"]
    assert result["bp_version"] == config["version"]
    assert result["rp_version"] == config["version"]

    world_dir = server_dir / "worlds" / "prismsculpt-smoke"
    assert not (world_dir / "stale.txt").exists()
    assert (world_dir / "levelname.txt").read_text(encoding="utf-8").strip()
    assert json.loads((world_dir / "world_behavior_packs.json").read_text()) == [
        {"pack_id": config["behaviorPack"]["uuid"], "version": [0, 1, 0]}
    ]
    assert json.loads((world_dir / "world_resource_packs.json").read_text()) == [
        {"pack_id": config["resourcePack"]["uuid"], "version": [0, 1, 0]}
    ]

    properties = (server_dir / "server.properties").read_text(encoding="utf-8")
    assert "# server defaults" in properties
    assert "foo=bar" in properties
    parsed = {}
    for line in properties.splitlines():
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            parsed[key] = value
    for key, value in REQUIRED_PROPERTIES.items():
        assert parsed[key] == value
    assert parsed["server-port"] == "19132"
    assert properties.endswith("\n")

    bp_dir = server_dir / "behavior_packs" / "PrismSculpt_BP"
    rp_dir = server_dir / "resource_packs" / "PrismSculpt_RP"
    assert (bp_dir / "manifest.json").is_file()
    assert (bp_dir / "pack_icon.png").is_file()
    assert (bp_dir / "scripts" / "main.js").is_file()
    assert (rp_dir / "manifest.json").is_file()
    assert (rp_dir / "pack_icon.png").is_file()
    assert not (rp_dir / "scripts").exists()
    assert (server_dir / "behavior_packs" / "vanilla" / "keep.txt").is_file()
    assert (server_dir / "resource_packs" / "vanilla" / "keep.txt").is_file()


def test_mount_addon_rejects_missing_manifest(tmp_path):
    addon_path = tmp_path / "broken.mcaddon"
    make_zip(addon_path, {"PrismSculpt_BP/pack_icon.png": b"not a manifest"})
    with pytest.raises(run_bds_smoke.BdsSmokeError, match=r"(?i)manifest"):
        run_bds_smoke.mount_addon(addon_path, tmp_path / "server")


def test_run_bds_process_passes_on_ready_and_marker(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import time\n"
        "print('Starting Server', flush=True)\n"
        "print('[Scripting] [INFO] Script engine initialized', flush=True)\n"
        "print('Server started.', flush=True)\n"
        "print('[PrismSculpt] PrismSculpt: initialized phase=2 preview', flush=True)\n"
        "time.sleep(30)\n",
    )
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=5.0, boot_window=0.3
    )
    assert result.ok is True
    assert result.ready_seen is True
    assert result.timed_out is False
    assert result.findings == []
    assert result.missing_markers == []
    log_text = (logs_dir / "bds.log").read_text(encoding="utf-8")
    assert "Server started." in log_text
    assert "PrismSculpt: initialized phase=2 preview" in log_text


def test_run_bds_process_works_with_relative_server_and_log_dirs(tmp_path, monkeypatch):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import time\n"
        "print('Server started.', flush=True)\n"
        "print('[PrismSculpt] PrismSculpt: initialized phase=2 preview', flush=True)\n"
        "time.sleep(30)\n",
    )
    monkeypatch.chdir(tmp_path)
    result = run_bds_smoke.run_bds_process(
        Path("server"), Path("logs"), ready_timeout=5.0, boot_window=0.2
    )
    assert result.ok is True, result.message
    assert (tmp_path / "logs" / "bds.log").is_file()


def test_run_bds_process_copies_content_log_files_into_logs_dir(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import time\n"
        "open('ContentLog2026-01-01_00-00-00.txt', 'w').write('content log line\\n')\n"
        "print('Server started.', flush=True)\n"
        "print('[PrismSculpt] PrismSculpt: initialized phase=2 preview', flush=True)\n"
        "time.sleep(30)\n",
    )
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=5.0, boot_window=0.2
    )
    assert result.ok is True, result.message
    copied = logs_dir / "ContentLog2026-01-01_00-00-00.txt"
    assert copied.read_text(encoding="utf-8") == "content log line\n"


def test_run_bds_process_fails_when_marker_missing(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import time\n"
        "print('Server started.', flush=True)\n"
        "time.sleep(30)\n",
    )
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=5.0, boot_window=0.2
    )
    assert result.ok is False
    assert result.ready_seen is True
    assert result.missing_markers == ["PrismSculpt: initialized"]
    assert [f.code for f in result.findings] == ["missing_marker"]


def test_run_bds_process_fails_on_script_error_in_log(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import time\n"
        "print('Server started.', flush=True)\n"
        "print('[Scripting] ReferenceError: bad', flush=True)\n"
        "print('[PrismSculpt] PrismSculpt: initialized phase=2 preview', flush=True)\n"
        "time.sleep(30)\n",
    )
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=5.0, boot_window=0.2
    )
    assert result.ok is False
    assert any(f.code == "script_error" and f.line == 2 for f in result.findings)


def test_run_bds_process_fails_on_exit_before_ready(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import sys\n"
        "print('Starting Server', flush=True)\n"
        "print('Server stopped early', flush=True)\n"
        "sys.exit(5)\n",
    )
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=5.0, boot_window=0.2
    )
    assert result.ok is False
    assert result.ready_seen is False
    assert result.timed_out is False
    assert result.exit_code == 5
    assert "before ready" in result.message.lower() or "exited" in result.message.lower()


def test_run_bds_process_times_out_waiting_for_ready(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    write_fake_binary(
        server_dir,
        "import time\n"
        "print('Starting Server', flush=True)\n"
        "time.sleep(30)\n",
    )
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=0.4, boot_window=0.1
    )
    assert result.ok is False
    assert result.ready_seen is False
    assert result.timed_out is True
    assert (logs_dir / "bds.log").is_file()


def test_run_bds_process_reports_unlaunchable_binary_clearly(tmp_path):
    server_dir = tmp_path / "server"
    server_dir.mkdir()
    binary = server_dir / "bedrock_server"
    binary.write_text("not executable\n", encoding="utf-8")
    logs_dir = tmp_path / "logs"
    result = run_bds_smoke.run_bds_process(
        server_dir, logs_dir, ready_timeout=1.0, boot_window=0.1
    )
    assert result.ok is False
    assert "launch" in result.message.lower() or "binary" in result.message.lower()


def test_cli_rejects_invalid_bds_version_before_network(capsys):
    rc = run_bds_smoke.main(["--bds-version", "not-a-version"])
    captured = capsys.readouterr()
    assert rc != 0
    assert "version" in captured.err.lower()
