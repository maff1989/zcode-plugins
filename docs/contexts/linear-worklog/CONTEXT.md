# linear-worklog context contract

## Responsibility

Keeps a Linear board true as work happens. The skill turns externally visible events into card
comments, moves status only when the evidence supports it, files follow-ups for gaps, and reconciles
merged work that was never closed.

## Owns

- `SKILL.md` — the policy.
- `references/linear-write-mechanics.md` — the write mechanics.
- `references/evidence-recipes.md` — the manual evidence fallback.
- `scripts/collect-evidence.py` — the read-only collector.

## Invariants

- The board is a record of what is true now; a green card is a claim and the remote is the evidence.
- Every Linear card ships through a pull request; a worktree, a signed commit, and a green verify are not delivery. No local merge into a source branch without an explicit Steward instruction for that card.
- The Linear GitHub integration closes a card when any of its PRs merges; a multi-PR card is reopened after each intermediate merge and closed only on the final PR.
- Local branches and worktrees are cleaned in the pass that closes or supersedes the card; remote per-card branches stay at their rebased tips while they carry review evidence.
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

## Open questions

No boundary questions are open. Per-card questions use the decision-package format in `SKILL.md`.
