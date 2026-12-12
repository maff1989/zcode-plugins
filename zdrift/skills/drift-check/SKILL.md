---
name: drift-check
description: Use before saying done, committing, opening a PR, or ending a subagent task. Runs the zdrift Stop checks and reconciles the wave's work orders.
---

# Drift check

Drift is a done-claim that is not backed by an accounting of the required work. The Stop hook reconciles your claims against machine-checkable evidence. A failed check must be fixed, not explained away.

## What the hook checks

1. **Verify (evidence).** The hook does not re-run repo verification; standards and CI own that. If your report claims a verify command passed, a ledger Bash run of it must exist, clean and untruncated, with no tool event recorded after it. Run the verify command after your last code change; zdrift's own check and report runs do not count as activity.
2. **Processes.** Nothing may keep running from the worktree or listen on configured ports. Kill what you started, or run `zdrift clean --kill`.
3. **Scope.** Changes stay inside `allowed_paths` and outside `forbidden_paths`. Deleting a test file needs a `boundary_test` note in the report.
4. **Report.** `drift-report.json` at the root, with `session`, `head`, `base`, `verify`, `files`, `processes`, `open_items`, `subagents`, and `orders` when a wave exists. Head must match `git rev-parse HEAD`; files must match the diff.
5. **Wave.** Every work order is done with evidence or declared open with a reason, and every Agent dispatch maps to the order it was handed.

## Parent, before dispatching a wave

1. Compile one work order per card into `.zcode/drift/orders/<id>.json`: `id`, `intent` prose, `dispatch`, optional `base`, and a `done_when` array of checkable clauses: `{"type":"files","expect":["path/**"],"mode":"any"|"all"}`, `{"type":"command","cmd":"..."}`, `{"type":"report","require":"subagent_verified"}`.
2. Write `.zcode/drift/wave.json`: `wave`, `status: "in_progress"`, `orders` listing the order paths.
3. Embed the order tag in each subagent's prompt exactly as shown by `zdrift check --order <path>` (format `[zdrift-order:<id>:<hash>]`). The hash binds the dispatch to that exact order text; editing an order after dispatch blocks the stop.
4. Command evidence lives only in your ledger (subagent tool events never reach it), so you run any verify-cited command yourself, after all work lands.
5. Before the final stop: fill `report.orders` (done or open with reason), countersign `subagents[].verified_by`, set the wave manifest `status` to `"complete"`. Mid-wave stops are advisory; the complete-claim stop is gated.

## Subagent, before returning

1. Run `zdrift check --order <path>` for your order. Satisfy every clause or report exactly which ones you could not.
2. Your own drift-report is not required; your results flow through the parent's report. Do not claim a clause you did not evidence.

## Everyone

A block names what failed. Fix the thing itself: run the command, kill the process, complete or reopen the order, refresh the head. Do not edit the report to satisfy the checker while leaving the drift in place.
