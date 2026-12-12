from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_manifests.py"


@pytest.fixture(scope="module")
def checker():
    spec = importlib.util.spec_from_file_location("check_manifests", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write_plugin(
    root: Path,
    name: str,
    *,
    plugin_name: str | None = None,
    version: str = "1.0.0",
    plugin_version: str | None = None,
) -> None:
    manifest = {
        "name": plugin_name if plugin_name is not None else name,
        "version": plugin_version if plugin_version is not None else version,
    }
    directory = root / name / ".zcode-plugin"
    directory.mkdir(parents=True)
    (directory / "plugin.json").write_text(
        json.dumps(manifest), encoding="utf-8"
    )


def write_marketplace(root: Path, entries: list) -> None:
    (root / "marketplace.json").write_text(
        json.dumps({"name": "test-plugins", "plugins": entries}),
        encoding="utf-8",
    )


def test_two_clean_entries_produce_one_line_each(checker, tmp_path):
    write_plugin(tmp_path, "alpha", version="1.0.0")
    write_plugin(tmp_path, "beta", version="2.3.4")
    write_marketplace(
        tmp_path,
        [
            {"name": "alpha", "source": "./alpha", "version": "1.0.0"},
            {"name": "beta", "source": "./beta", "version": "2.3.4"},
        ],
    )

    lines, problems = checker.check_marketplace(tmp_path)

    assert problems == []
    assert lines == ["alpha 1.0.0", "beta 2.3.4"]


def test_missing_plugin_manifest_names_the_entry(checker, tmp_path):
    write_marketplace(
        tmp_path, [{"name": "ghost", "source": "./ghost", "version": "1.0.0"}]
    )

    lines, problems = checker.check_marketplace(tmp_path)

    assert lines == []
    assert len(problems) == 1
    assert "ghost" in problems[0]
    assert "plugin.json" in problems[0]


def test_source_must_match_the_entry_name(checker, tmp_path):
    write_plugin(tmp_path, "alpha", version="1.0.0")
    write_marketplace(
        tmp_path, [{"name": "alpha", "source": "./other", "version": "1.0.0"}]
    )

    _, problems = checker.check_marketplace(tmp_path)

    assert len(problems) == 1
    assert "alpha" in problems[0]
    assert "./alpha" in problems[0]


def test_name_mismatch_names_both_spellings(checker, tmp_path):
    write_plugin(tmp_path, "alpha", plugin_name="renamed", version="1.0.0")
    write_marketplace(
        tmp_path, [{"name": "alpha", "source": "./alpha", "version": "1.0.0"}]
    )

    _, problems = checker.check_marketplace(tmp_path)

    assert len(problems) == 1
    assert "alpha" in problems[0]
    assert "renamed" in problems[0]


def test_version_mismatch_names_both_versions(checker, tmp_path):
    write_plugin(tmp_path, "alpha", version="1.0.0", plugin_version="9.9.9")
    write_marketplace(
        tmp_path, [{"name": "alpha", "source": "./alpha", "version": "1.0.0"}]
    )

    _, problems = checker.check_marketplace(tmp_path)

    assert len(problems) == 1
    assert "alpha" in problems[0]
    assert "1.0.0" in problems[0]
    assert "9.9.9" in problems[0]


def test_entry_without_version_is_a_mismatch(checker, tmp_path):
    write_plugin(tmp_path, "alpha", version="1.0.0")
    write_marketplace(
        tmp_path, [{"name": "alpha", "source": "./alpha"}]
    )

    _, problems = checker.check_marketplace(tmp_path)

    assert len(problems) == 1
    assert "alpha" in problems[0]


def test_every_entry_is_validated_not_just_the_first(checker, tmp_path):
    write_plugin(tmp_path, "healthy", version="1.0.0")
    write_plugin(tmp_path, "broken", version="2.0.0", plugin_version="3.0.0")
    write_marketplace(
        tmp_path,
        [
            {"name": "healthy", "source": "./healthy", "version": "1.0.0"},
            {"name": "broken", "source": "./broken", "version": "2.0.0"},
        ],
    )

    _, problems = checker.check_marketplace(tmp_path)

    assert len(problems) == 1
    assert "broken" in problems[0]
    assert "healthy" not in problems[0]


def test_unparseable_plugin_json_names_the_entry(checker, tmp_path):
    directory = tmp_path / "alpha" / ".zcode-plugin"
    directory.mkdir(parents=True)
    (directory / "plugin.json").write_text("{not json", encoding="utf-8")
    write_marketplace(
        tmp_path, [{"name": "alpha", "source": "./alpha", "version": "1.0.0"}]
    )

    _, problems = checker.check_marketplace(tmp_path)

    assert len(problems) == 1
    assert "alpha" in problems[0]


def test_non_object_entry_is_named_by_index(checker, tmp_path):
    write_marketplace(tmp_path, ["not-a-plugin"])

    _, problems = checker.check_marketplace(tmp_path)

    assert problems == ["plugins[0]: entry is not an object"]


def test_unreadable_marketplace_is_a_problem(checker, tmp_path):
    (tmp_path / "marketplace.json").write_text("{broken", encoding="utf-8")

    lines, problems = checker.check_marketplace(tmp_path)

    assert lines == []
    assert len(problems) == 1
    assert "marketplace.json" in problems[0]


def test_main_prints_one_line_per_plugin_and_exits_zero(checker, tmp_path, capsys):
    write_plugin(tmp_path, "alpha", version="1.0.0")
    write_marketplace(
        tmp_path, [{"name": "alpha", "source": "./alpha", "version": "1.0.0"}]
    )

    assert checker.main(tmp_path) == 0
    assert capsys.readouterr().out.splitlines() == ["alpha 1.0.0"]


def test_main_prints_problems_and_exits_one(checker, tmp_path, capsys):
    write_marketplace(
        tmp_path, [{"name": "ghost", "source": "./ghost", "version": "1.0.0"}]
    )

    assert checker.main(tmp_path) == 1
    assert "ghost" in capsys.readouterr().out


def test_real_marketplace_is_consistent(checker):
    lines, problems = checker.check_marketplace(SCRIPT.parents[1])

    assert problems == []
    assert [line.split()[0] for line in lines] == [
        "linear-workflow",
        "zdrift",
        "zstate",
    ]
