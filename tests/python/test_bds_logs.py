from pathlib import Path

import pytest

from tools.ci import inspect_bds_logs

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "bds"
MARKER = "PrismSculpt: initialized"


def read_fixture(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


def codes(result):
    return [finding.code for finding in result.findings]


def test_ready_marker_constant_is_documented():
    assert inspect_bds_logs.READY_MARKER == "Server started."


def test_good_startup_log_passes():
    result = inspect_bds_logs.inspect_text(read_fixture("good-startup.log"), [MARKER])
    assert result.ok is True
    assert result.findings == []
    assert result.missing_markers == []


def test_harmless_informational_scripting_line_passes():
    text = read_fixture("good-informational-scripting.log")
    assert "[Scripting] [INFO] Script engine initialized" in text
    result = inspect_bds_logs.inspect_text(text, [MARKER])
    assert result.ok is True
    assert result.findings == []
    assert result.missing_markers == []


@pytest.mark.parametrize(
    "line",
    [
        "[Scripting] [PrismSculpt] Discovery: done (1507/1507 processed) | added 1507, updated 0, unchanged 0, unavailable 0, errors 0",
        "[Scripting] Discovery summary: errors 0",
        "[Scripting] Registry scan completed with 0 errors",
    ],
)
def test_zero_error_count_in_informational_scripting_line_passes(line):
    text = "\n".join(
        [
            "Server started.",
            line,
            "[PrismSculpt] PrismSculpt: initialized phase=3 preview",
        ]
    )
    result = inspect_bds_logs.inspect_text(text, [MARKER])
    assert result.ok is True
    assert result.findings == []
    assert result.missing_markers == []


def test_nonzero_error_count_in_scripting_line_still_fails():
    text = "\n".join(
        [
            "Server started.",
            "[Scripting] Discovery summary: errors 2",
            "[PrismSculpt] PrismSculpt: initialized phase=3 preview",
        ]
    )
    result = inspect_bds_logs.inspect_text(text, [MARKER])
    assert result.ok is False
    assert codes(result) == ["script_error"]
    assert result.findings[0].line == 2


def test_bad_script_error_is_reported_with_line_number():
    result = inspect_bds_logs.inspect_text(read_fixture("bad-script-error.log"), [MARKER])
    assert result.ok is False
    script_findings = [f for f in result.findings if f.code == "script_error"]
    assert len(script_findings) == 1
    assert script_findings[0].line == 3
    assert "ReferenceError" in script_findings[0].message
    assert result.missing_markers == []


def test_bad_manifest_error_is_reported_with_line_number():
    result = inspect_bds_logs.inspect_text(read_fixture("bad-manifest-error.log"), [MARKER])
    assert result.ok is False
    manifest_findings = [f for f in result.findings if f.code == "manifest_error"]
    assert len(manifest_findings) == 1
    assert manifest_findings[0].line == 2
    assert "manifest" in manifest_findings[0].message.lower()
    assert result.missing_markers == []


def test_missing_marker_fails_even_without_error_lines():
    result = inspect_bds_logs.inspect_text(read_fixture("bad-missing-marker.log"), [MARKER])
    assert result.ok is False
    assert result.missing_markers == [MARKER]
    assert codes(result) == ["missing_marker"]
    assert result.findings[0].line is None


def test_case_insensitive_failure_patterns_cover_script_entry_errors():
    text = "\n".join(
        [
            "Server started.",
            "[scripting] typeerror: something broke",
            "[SCRIPTING] Unable to load script scripts/main.js",
            "[PrismSculpt] PrismSculpt: initialized phase=3 preview",
        ]
    )
    result = inspect_bds_logs.inspect_text(text, [MARKER])
    assert result.ok is False
    found_codes = set(codes(result))
    assert "script_error" in found_codes
    assert "script_entry_error" in found_codes
    assert any(f.line == 2 for f in result.findings)
    assert any(f.line == 3 for f in result.findings)


@pytest.mark.parametrize(
    "line",
    [
        "Failed to parse resource pack manifest",
        "invalid dependency declared in manifest",
        "Unknown dependency: @minecraft/server-ui",
        "Behavior pack rejected by server",
        "Content pack load failure",
        "Missing manifest for behavior pack",
        "Script module not found for PrismSculpt_BP",
        "scripts/main.js not found",
        "Cannot find module '@minecraft/server'",
    ],
)
def test_manifest_and_entry_failure_variants_are_detected(line):
    text = "\n".join(
        [
            "Server started.",
            line,
            "[PrismSculpt] PrismSculpt: initialized phase=3 preview",
        ]
    )
    result = inspect_bds_logs.inspect_text(text, [MARKER])
    assert result.ok is False
    assert any(f.line == 2 for f in result.findings)
    assert set(codes(result)) & {"manifest_error", "script_entry_error"}


def test_reports_all_missing_markers_and_multiple_findings():
    text = "\n".join(
        [
            "[Scripting] RangeError: out of bounds",
            "[Scripting] Unhandled promise rejection",
        ]
    )
    result = inspect_bds_logs.inspect_text(text, [MARKER, "second marker"])
    assert result.ok is False
    assert result.missing_markers == [MARKER, "second marker"]
    script_findings = [f for f in result.findings if f.code == "script_error"]
    assert [f.line for f in script_findings] == [1, 2]


def test_cli_returns_zero_for_good_log_and_nonzero_for_bad(capsys):
    rc = inspect_bds_logs.main([str(FIXTURES / "good-startup.log")])
    out = capsys.readouterr().out
    assert rc == 0
    assert "PASS" in out

    rc = inspect_bds_logs.main([str(FIXTURES / "bad-script-error.log")])
    captured = capsys.readouterr()
    assert rc != 0
    assert "FAIL" in captured.out
    assert "line 3" in captured.out

    rc = inspect_bds_logs.main([str(FIXTURES / "bad-missing-marker.log")])
    captured = capsys.readouterr()
    assert rc != 0
    assert MARKER in captured.out

    rc = inspect_bds_logs.main(
        [str(FIXTURES / "bad-missing-marker.log"), "--expect", "custom marker"]
    )
    captured = capsys.readouterr()
    assert rc != 0
    assert "custom marker" in captured.out


def test_cli_multiple_files_fails_if_any_file_fails(capsys):
    rc = inspect_bds_logs.main(
        [
            str(FIXTURES / "good-startup.log"),
            str(FIXTURES / "bad-manifest-error.log"),
        ]
    )
    captured = capsys.readouterr()
    assert rc != 0
    assert "good-startup.log" in captured.out
    assert "bad-manifest-error.log" in captured.out
