from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

SCRIPT = (
    Path(__file__).resolve().parents[1]
    / "linear-workflow"
    / "skills"
    / "linear-worklog"
    / "scripts"
    / "collect-evidence.py"
)


@pytest.fixture(scope="module")
def collector():
    spec = importlib.util.spec_from_file_location("collect_evidence", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_github_slug_accepts_https_and_ssh(collector):
    assert collector.github_slug("https://github.com/owner/repo.git") == "owner/repo"
    assert collector.github_slug("https://github.com/owner/repo") == "owner/repo"
    assert collector.github_slug("https://github.com/owner/repo/") == "owner/repo"
    assert collector.github_slug("git@github.com:owner/repo.git") == "owner/repo"


def test_github_slug_rejects_other_hosts_and_empty_input(collector):
    assert collector.github_slug("https://gitlab.com/owner/repo.git") is None
    assert collector.github_slug("https://example.com/owner/repo") is None
    assert collector.github_slug(None) is None


def test_to_markdown_renders_the_snapshot(collector):
    data = {
        "repo": "/tmp/repo",
        "issue": "DEV-1",
        "branch": "owner/dev-1-work",
        "head": "a" * 40,
        "base": "origin/main",
        "merge_base": "b" * 40,
        "working_tree": {"clean": True, "paths": []},
        "commits": ["1234567 do the thing"],
        "pr": None,
        "tag_at_head": "v0.2.4",
        "latest_release": None,
        "package": None,
        "npm_dist_tags": {},
        "warnings": ["example warning"],
    }

    rendered = collector.to_markdown(data)

    assert rendered.startswith("## Evidence snapshot")
    assert "- Issue: `DEV-1`" in rendered
    assert f"- Head: `{'a' * 40}`" in rendered
    assert "- Working tree: clean" in rendered
    assert "- Commits since base (1):" in rendered
    assert "- Tag at HEAD: `v0.2.4`" in rendered
    assert "example warning" in rendered
