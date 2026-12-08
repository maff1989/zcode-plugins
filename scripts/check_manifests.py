#!/usr/bin/env python3
"""Check that the marketplace and plugin manifests agree."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    marketplace = json.loads((ROOT / "marketplace.json").read_text(encoding="utf-8"))
    plugin = json.loads(
        (ROOT / "linear-workflow" / ".zcode-plugin" / "plugin.json").read_text(
            encoding="utf-8"
        )
    )
    entries = [p for p in marketplace["plugins"] if p["name"] == plugin["name"]]
    if not entries:
        print(f"{plugin['name']} is missing from marketplace.json")
        return 1

    entry = entries[0]
    if entry["source"] != "./linear-workflow":
        print(f"unexpected source: {entry['source']}")
        return 1
    if entry["version"] != plugin["version"]:
        print(
            f"version mismatch: marketplace {entry['version']} "
            f"!= plugin {plugin['version']}"
        )
        return 1

    print(f"{plugin['name']} {plugin['version']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
