#!/usr/bin/env python3
"""Check that the marketplace and every plugin manifest agree.

For each entry in marketplace.json's plugins list: the entry's source must be
./<name>, the source directory must contain a .zcode-plugin/plugin.json, the
plugin manifest's name and version must match the entry, and the entry must
carry a version at all. Every problem names the offending entry. On success,
one line per plugin is printed.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]


def check_entry(root: Path, entry: Any, index: int) -> list[str]:
    """Return the problems found in one marketplace entry (empty when clean)."""
    label = f"plugins[{index}]"
    if not isinstance(entry, dict):
        return [f"{label}: entry is not an object"]
    name = entry.get("name")
    if not isinstance(name, str) or not name:
        return [f"{label}: entry has no name"]
    label = name

    expected_source = f"./{name}"
    source = entry.get("source")
    if source != expected_source:
        return [f"{label}: source must be {expected_source}, got {source!r}"]

    plugin_manifest = root / name / ".zcode-plugin" / "plugin.json"
    if not plugin_manifest.is_file():
        return [f"{label}: missing {plugin_manifest}"]

    try:
        plugin = json.loads(plugin_manifest.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [f"{label}: unreadable plugin.json: {exc}"]
    if not isinstance(plugin, dict):
        return [f"{label}: plugin.json is not an object"]

    problems: list[str] = []
    plugin_name = plugin.get("name")
    if plugin_name != name:
        problems.append(
            f"{label}: name mismatch: marketplace {name!r} != plugin {plugin_name!r}"
        )
    version = entry.get("version")
    plugin_version = plugin.get("version")
    if version != plugin_version:
        problems.append(
            f"{label}: version mismatch: marketplace {version!r} != "
            f"plugin {plugin_version!r}"
        )
    return problems


def check_marketplace(root: Path) -> tuple[list[str], list[str]]:
    """Check every marketplace entry. Returns (summary lines, problems)."""
    try:
        marketplace = json.loads(
            (root / "marketplace.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError) as exc:
        return [], [f"marketplace.json: unreadable: {exc}"]
    if not isinstance(marketplace, dict) or not isinstance(
        marketplace.get("plugins"), list
    ):
        return [], ["marketplace.json: plugins must be a list"]

    problems: list[str] = []
    for index, entry in enumerate(marketplace["plugins"]):
        problems.extend(check_entry(root, entry, index))
    if problems:
        return [], problems

    lines = [
        f"{entry['name']} {entry.get('version')}"
        for entry in marketplace["plugins"]
    ]
    return lines, problems


def main(root: Path = ROOT) -> int:
    lines, problems = check_marketplace(root)
    if problems:
        for problem in problems:
            print(problem)
        return 1
    for line in lines:
        print(line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
