"""Validate the complete batch receipt for a dedicated staging request."""

import hashlib
import json
from pathlib import Path
import re
import stat


def validate_batch_programs(
    manifest_path: Path,
    programs: Path,
    sources: list[str],
    expected_classes: dict[str, str] | None = None,
) -> list[tuple[dict, Path]]:
    """Accept only one ordinary, verified, non-namespaced program for each requested source.

    These staging commands use a new output directory and cannot consume skipped,
    failed, specialized or namespaced programs. Do not read an arbitrary file
    from the compiler's receipt: authenticate its path against the expected leaf.
    """
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if (
        not isinstance(manifest, dict)
        or manifest.get("schemaVersion") != "typeudon-batch/v1"
    ):
        raise RuntimeError("Unexpected compiler batch manifest schema")
    if manifest.get("failures") != [] or manifest.get("skipped") != []:
        raise RuntimeError("Compiler batch did not complete every requested source")
    entries = manifest.get("outputs")
    if (
        not isinstance(entries, list)
        or any(
            not isinstance(entry, dict) or not isinstance(entry.get("source"), str)
            for entry in entries
        )
        or sorted(entry["source"] for entry in entries) != sorted(sources)
    ):
        raise RuntimeError("Compiler output does not match the requested behaviour entries")

    if not stat.S_ISDIR(programs.lstat().st_mode):
        raise RuntimeError("Compiler programs path is not a directory")

    verified = []
    names = set()
    for entry in entries:
        class_name = entry.get("className")
        if (
            not isinstance(class_name, str)
            or not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", class_name)
            or "namespace" in entry
            or "specializes" in entry
            or (
                expected_classes is not None
                and expected_classes.get(entry["source"]) != class_name
            )
        ):
            raise RuntimeError("Invalid or unexpected compiler program class")
        name = class_name + ".tasm"
        if name in names:
            raise RuntimeError(f"Duplicate program name: {name}")
        names.add(name)
        path = programs / name
        if entry.get("tasmPath") != str(path):
            raise RuntimeError(f"Unexpected compiler artifact path: {name}")
        warnings = entry.get("warnings")
        if not isinstance(warnings, list) or any(
            not isinstance(warning, dict)
            or not isinstance(warning.get("code"), str)
            or not isinstance(warning.get("message"), str)
            for warning in warnings
        ):
            raise RuntimeError(f"Invalid compiler warnings: {name}")
        info = path.lstat()
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_size == 0
            or hashlib.sha256(path.read_bytes()).hexdigest() != entry.get("tasmSha256")
        ):
            raise RuntimeError(f"Missing or stale compiler artifact: {name}")
        verified.append((entry, path))

    if {path.name for path in programs.glob("*.tasm")} != names:
        raise RuntimeError("Unexpected extra compiler output")
    return verified
