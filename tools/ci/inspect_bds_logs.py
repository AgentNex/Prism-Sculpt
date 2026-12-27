#!/usr/bin/env python3
"""Inspect Minecraft Bedrock Dedicated Server (BDS) logs for PrismSculpt smoke runs.

Failure findings (case-insensitive, reported with 1-based line numbers):

a) Scripting failures: any line containing ``[Scripting]`` whose text includes
   error/exception/failure keywords: error, exception, failed, failure,
   TypeError, ReferenceError, SyntaxError, RangeError, unhandled, rejection,
   reject, stack trace, cannot find module, failed/unable to load script.
   Harmless informational lines such as ``[Scripting] [INFO] Script engine
   initialized`` pass, as do zero-count summary lines such as ``errors 0`` or
   ``0 errors``; nonzero counts still fail.
b) Manifest/pack parse, rejection, or load failures: failed to load/parse a
   behavior/resource pack or manifest, invalid manifest/UUID/version/dependency,
   unknown dependency, pack rejected, content pack load failure, missing
   manifest, script module not found.
c) Missing script entry/module errors: ``scripts/main.js`` not found/missing,
   failed/unable to load script, cannot find module, missing script module.
d) Expected startup/script marker absent (for example ``PrismSculpt:
   initialized``), which means the test world did not run the PrismSculpt BP.

The module also exposes ``READY_MARKER = "Server started."`` for the smoke
runner. Ready-timeout enforcement belongs to the runner, not this parser.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Sequence

READY_MARKER = "Server started."
DEFAULT_EXPECTED_MARKERS = ("PrismSculpt: initialized",)

SCRIPT_ERROR_RE = re.compile(
    r"\b(?:errors?|exceptions?|fail(?:ed|ure|ures)?|typeerror|referenceerror|"
    r"syntaxerror|rangeerror|unhandled|reject(?:ed|ion|ions)?|stack trace|"
    r"cannot find module|unable to load)\b",
    re.IGNORECASE,
)

ZERO_ERROR_COUNT_RE = re.compile(
    r"\b(?:0\s+errors?|errors?\s*[:=]?\s*0)\b",
    re.IGNORECASE,
)

MANIFEST_ERROR_PATTERNS = (
    re.compile(
        r"failed to (?:load|parse) (?:the )?(?:(?:behavior|resource) )?"
        r"(?:pack|manifest)",
        re.IGNORECASE,
    ),
    re.compile(r"invalid (?:manifest|uuid|version|dependency|pack)", re.IGNORECASE),
    re.compile(r"unknown dependency", re.IGNORECASE),
    re.compile(r"pack rejected", re.IGNORECASE),
    re.compile(r"content pack load fail(?:ed|ure)", re.IGNORECASE),
    re.compile(r"missing manifest", re.IGNORECASE),
    re.compile(r"script module not found", re.IGNORECASE),
    re.compile(r"manifest.{0,40}(?:failed|rejected|invalid)", re.IGNORECASE),
)

SCRIPT_ENTRY_PATTERNS = (
    re.compile(r"scripts/main\.js.{0,40}(?:not found|missing)", re.IGNORECASE),
    re.compile(r"(?:not found|missing).{0,40}scripts/main\.js", re.IGNORECASE),
    re.compile(r"(?:failed|unable|failure) to load script", re.IGNORECASE),
    re.compile(r"cannot find module", re.IGNORECASE),
    re.compile(r"missing script module", re.IGNORECASE),
    re.compile(r"script (?:entry|module).{0,30}(?:not found|missing)", re.IGNORECASE),
)


@dataclass(frozen=True)
class Finding:
    """One documented log failure. ``line`` is None for whole-output findings."""

    line: int | None
    code: str
    message: str

    def format(self) -> str:
        if self.line is None:
            return f"[{self.code}] {self.message}"
        return f"line {self.line}: [{self.code}] {self.message}"


@dataclass
class LogInspectionResult:
    ok: bool
    findings: list[Finding] = field(default_factory=list)
    missing_markers: list[str] = field(default_factory=list)


def inspect_text(
    text: str,
    expected_markers: Sequence[str] | str | None = None,
) -> LogInspectionResult:
    """Inspect BDS log text and report findings and missing expected markers."""
    if expected_markers is None:
        markers: tuple[str, ...] = DEFAULT_EXPECTED_MARKERS
    elif isinstance(expected_markers, str):
        markers = (expected_markers,)
    else:
        markers = tuple(expected_markers)

    findings: list[Finding] = []
    for line_number, raw_line in enumerate(text.splitlines(), start=1):
        line = raw_line.rstrip("\r\n")
        stripped = line.strip()
        lowered = line.lower()

        script_error_text = ZERO_ERROR_COUNT_RE.sub("", line)
        if "[scripting]" in lowered and SCRIPT_ERROR_RE.search(script_error_text):
            findings.append(
                Finding(
                    line=line_number,
                    code="script_error",
                    message=f"Scripting error in log: {stripped}",
                )
            )

        if any(pattern.search(line) for pattern in MANIFEST_ERROR_PATTERNS):
            findings.append(
                Finding(
                    line=line_number,
                    code="manifest_error",
                    message=f"Manifest or pack failure: {stripped}",
                )
            )

        if any(pattern.search(line) for pattern in SCRIPT_ENTRY_PATTERNS):
            findings.append(
                Finding(
                    line=line_number,
                    code="script_entry_error",
                    message=f"Script entry/module failure: {stripped}",
                )
            )

    missing_markers: list[str] = []
    for marker in markers:
        if marker not in text:
            missing_markers.append(marker)
            findings.append(
                Finding(
                    line=None,
                    code="missing_marker",
                    message=f"Expected marker not found: {marker}",
                )
            )

    return LogInspectionResult(
        ok=not findings and not missing_markers,
        findings=findings,
        missing_markers=missing_markers,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Inspect Bedrock Dedicated Server logs for PrismSculpt smoke runs"
    )
    parser.add_argument("files", nargs="+", help="One or more BDS log files")
    parser.add_argument(
        "--expect",
        action="append",
        default=None,
        help=(
            "Expected marker (repeatable). Defaults to "
            f"{DEFAULT_EXPECTED_MARKERS[0]!r}."
        ),
    )
    args = parser.parse_args(argv)
    expected = tuple(args.expect) if args.expect else DEFAULT_EXPECTED_MARKERS

    overall_ok = True
    for filename in args.files:
        path = Path(filename)
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            overall_ok = False
            print(f"FAIL {filename}: unable to read log: {exc}")
            continue
        result = inspect_text(text, expected)
        if result.ok:
            print(f"PASS {filename}")
            continue
        overall_ok = False
        print(f"FAIL {filename}")
        for finding in result.findings:
            print(f"  {finding.format()}")
    return 0 if overall_ok else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
