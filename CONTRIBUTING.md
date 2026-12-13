# Contributing

## Setup

- Python 3.10 or newer; `.python-version` pins 3.12.
- `git`, GitHub CLI (`gh`), and `uv` for the test run.
- Node is not required to build the plugin; the skills are Markdown.

Run `make verify`. It validates both manifests, compiles the Python sources, and runs the tests
through `uv`. CI runs the same target, so a green local run is the same check the pull request
will get.

## Branches and commits

- Branch from `main`: `<area>/<short-description>`, for example `worklog-branch-cleanup`.
- Use Conventional Commits: `feat(linear-worklog): ...`, `fix(qa): ...`, `docs: ...`.
- The subject says what changed; the body says why. The diff shows the what.
- Open a PR. `main` accepts squash merges only; the PR title becomes the commit subject.

## Release

1. Bump the bundled skill's `metadata.version` in
   `linear-workflow/skills/linear-worklog/SKILL.md`.
2. Bump the plugin `version` in `linear-workflow/.zcode-plugin/plugin.json` and `marketplace.json`;
   they must match.
3. Commit on a feature branch, push, open a PR, and squash-merge it.
4. Tag the merge commit on `main` with `git tag -a vX.Y.Z -m "linear-workflow vX.Y.Z"`, then push
   the tag.
5. Refresh the marketplace and update the installed plugin in **Settings → Plugins**.

There is no CHANGELOG file; the release commit body is the changelog entry. Write it as if it were
the release note.

## What belongs in the plugin

- Edit the source under `linear-workflow/`. The installed copy in the ZCode plugin cache is
  generated; never edit it.
- Keep skill instructions in their skill directories. The root README describes distribution, not
  skill behavior.
- Public surfaces (Linear cards with a publication label, marketplace listings) must not carry
  secrets, internal hostnames, or customer data.

## Structure

See `REPO.md` for the generated structural assessment, and `AGENTS.md` for the commands and
boundaries an agent needs.
