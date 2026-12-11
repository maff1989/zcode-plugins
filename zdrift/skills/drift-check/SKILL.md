---
name: drift-check
description: Use before saying done, committing, opening a PR, or ending a subagent task. Runs the zdrift Stop checks.
---

# Drift check

The zdrift Stop hook runs four checks before this session may finish. A failed check must be fixed, not explained away. Run `zdrift check --block` yourself before stopping so nothing is a surprise.

## The four checks

1. **Verify.** The configured `fast` or `verify` command must exit 0. If your report claims a verify pass, a real `Bash` run of that command must appear in the session ledger with a successful, untruncated result. A claimed pass with no matching run is a block.
2. **Processes.** No process may keep running with its working directory inside the worktree, and nothing may listen on the configured ports. Started a dev server, mock upstream, or headless browser? Stop it, or run `zdrift clean --kill`.
3. **Scope.** Changed and untracked files must stay inside `allowed_paths` and outside `forbidden_paths` from `.zcode/drift.json`. Deleting a test file is a block unless the report carries a `boundary_test` note with the reason.
4. **Report.** `drift-report.json` at the worktree root must exist with `session`, `head`, `base`, `verify` (`cmd`, `exit`), `files`, `processes`, `open_items`, and `subagents` when the Agent tool was used. Its `head` must equal `git rev-parse HEAD` and its `files` must match the real diff.

## Before stopping

1. Run `zdrift report` to generate the report draft, then complete it: fill `open_items`, and for each subagent set `head` and `verified_by`.
2. Run the verify command so the ledger has a real successful run.
3. Run `zdrift check --block`. Fix everything it names. When `zdrift` is not on PATH, the Stop hook's message shows the absolute command from the plugin cache; use that.
4. Stop. The hook re-runs the checks and blocks with the reasons if anything is still wrong.

A block names what failed. Fix the thing itself: run the check, kill the process, move or revert the file, refresh the head. Do not edit the report to satisfy the checker while leaving the drift in place.
