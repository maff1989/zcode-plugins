# linear-worklog context contract

## Responsibility

Keeps a Linear board true as work happens. The skill turns externally visible events into card
comments, moves status only when the evidence supports it, files follow-ups for gaps, and reconciles
merged work that was never closed.

## Owns

- `SKILL.md`: the policy, delivery gate, target resolution, status rules, and event log.
- `references/linear-write-mechanics.md`: the write mechanics.
- `references/delivery-and-cleanup.md`: branch and worktree cleanup, wave-boundary reconciliation, and parked work and handoffs.
- `references/board-operations.md`: delegation handoff and read-back, concurrent writers, status extras, done-when shape, follow-up cards, project updates, and publication labels.
- `references/templates-and-gotchas.md`: comment and card templates, reconciliation gotchas, and the full quick checklist.
- `references/evidence-recipes.md`: the manual evidence fallback.
- `scripts/collect-evidence.py`: the read-only collector.

## Invariants

- The board is a record of what is true now; a green card is a claim and the remote is the evidence.
- Every Linear card ships through a pull request; a worktree, a signed commit, and a green verify are not delivery. No local merge into a source branch without an explicit Steward instruction for that card.
- The Linear GitHub integration closes a card when any of its PRs merges; a multi-PR card is reopened after each intermediate merge and closed only on the final PR.
- Local branches and worktrees are cleaned in the pass that closes or supersedes the card; remote branches for standalone cards stay at their rebased tips while they carry review evidence; feature branches are deleted only after their PR lands and the Steward rules it.
- One comment per externally visible event, written before the turn ends.
- `Done` requires the card's own observation on the remote, not "code written".
- A write is read back; a success response is not proof.
- Another writer's comment is never edited; corrections are appended.
- Status names and label names are resolved from the team before use.
- A card's done-when is the only legitimate source of `Done`.

## Contracts

Consumes: the Linear MCP tools, `git`, `gh`, and `npm` through the collector, and the user's
rulings.

Produces: card comments, status moves, follow-up cards, project status updates, and
links/attachments. It exposes the status table, the target-resolution order, and the branch and
worktree cleanup rules as the operator-facing contract.

Tool surface: ZCode's `.mcp.json` and plugin manifest server schema have no per-server tool
allowlist or denylist field, so the plugin ships none. Tool search Local defers the Linear tool
schemas so the first model request carries no Linear schema bytes, with tools loaded on demand.

## Open questions

No boundary questions are open. Per-card questions use the decision-package format in `SKILL.md`.
