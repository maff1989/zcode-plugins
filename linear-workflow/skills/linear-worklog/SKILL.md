---
name: linear-worklog
description: "Use whenever work touches a Linear issue, project, or initiative, including a Linear URL or <TEAM>-### identifier, a branch or commit naming Linear work, or a repository/PR whose work is tracked in Linear. Keeps the board true as work happens: comments on pushed commit ranges, PR opens and merges, releases, and publishes; moves status at verified milestones; files follow-ups for gaps; and reconciles merged work that was never closed. Use even when the user does not explicitly ask for a Linear update."
license: MIT
compatibility: "Requires git, Python 3.10+, GitHub CLI (gh), npm, and the Linear MCP tools. The evidence script is read-only; all Linear writes go through the MCP."
metadata:
  version: 1.9.0
  tags: [linear, worklog, delivery, accountability, mcp]
  related_skills: [qa]
---

# Linear Worklog

## When to Use

Any task where Linear work is in play:

- the user gives a Linear URL, `<TEAM>-###` identifier, or names a project/initiative;
- the working branch or a commit names a Linear issue (`<team>-353-...`, `<TEAM>-353`);
- a PR, release, tag, npm publish, or deploy belongs to tracked work;
- the user asks to reconcile a board, close merged work, or capture missed updates.

This is a standing rule, not an optional add-on. If commit/PR/release activity happened, the owning issue must say so before the turn ends. Do not wait to be asked.

For a read-only board review, do not use the write path: read the board, verify claims, and return the analysis. The `/linear-review` command is the read-only entry point. For filing a bug from conversational QA, use `qa`. This skill is for work that is being done and recorded.

## Review Posture

A review request is read-only unless the user says otherwise. State the posture at the start: "review only, no writes." Separate factual defects from new work:

- A stale relation, a status that contradicts the forge, or a description that contradicts its target date is a factual defect. Put the exact fix in the review as a proposed write, with the tool call and the values.
- A new gap or follow-up is a proposed card. Put the title, body, and home in the review.

If the user then asks for the worklog pass, apply the proposed writes and file the cards. Do not leave a known defect as prose that the next session has to rediscover.

## The One Rule

The board is a record of what is true now. A green card is a claim; the remote is the evidence.

A merged PR with an open card is a board defect. A Done card whose own done-when is unmet is a worse defect, because it hides risk. Fix both in the same pass that discovers them.

## Delivery

Every Linear card ships through a pull request. A worktree, a signed commit, and a green verify are preparation; none of them is delivery.

- One feature branch per feature carries the PR; a standalone card's own branch is its feature branch. A multi-item wave has a wave branch cut from the feature branch and local item branches that squash-merge up. One PR per feature branch, not per card, and the PR body lists every card it carries.
- The parent opens the feature PR from the feature branch that carries the card's work, with evidence: head SHA, verification commands and results, open items. For a multi-card feature, each card's own event comment holds its evidence. The Steward (the user who owns the board) merges it.
- Public repositories follow `forge-ops`: the parent's push and PR need the Steward's explicit go per instance, and the parent hands over the title and body when required. Private repositories follow `waves`: the parent may push and open the PR.
- A card in a multi-card feature moves to `In Review` when the feature PR opens and closes only when the PR merges and the card's own done-when is verified. If a merge auto-closes a card whose criterion is unmet, reopen it and comment the open items.
- Never fast-forward or merge locally into `main`, `master`, or any other source branch, even when the branch is clean and every gate passes. The parent may merge item work into the feature and wave branches locally because that is integration, not delivery.
- The only bypass is a deliberate source-branch change the Steward explicitly instructs for that card. A handoff that says "the parent merges" is not that instruction; do not infer the bypass.
- If a PR cannot be opened, park the card with a resume block and report the blocker. Do not take the local shortcut.
- Branch topology and the PR unit are owned by `forge-ops`. Push and PR cadence, and PR text, are owned by `waves`. This skill owns the delivery gate.

## Delegation

When implementation is delegated to subagents, each subagent writes its own Linear record for its assigned card: the event comment, the status move its evidence supports, and links. It writes before ending the turn in which the event happened, then reports what it wrote and any gap it found. The parent agent verifies every write before the turn ends.

Why: the subagent holds the evidence at the moment it exists, so the comment carries the exact SHAs, run URLs, and error strings instead of a relayed summary. Parallel writers are safe when the cards are disjoint and every write is read back: the board stays a single record because no claim stands unverified, not because only one process may write. Follow-ups cross card and project scope, so the subagent reports the gap and the parent coordinates the card.

Handoff requirements:

- Give each subagent its card identifier, branch name, done-when, current status, and the user's rulings that constrain the work.
- Assign disjoint cards. A subagent writes only its assigned card (comments, links, and the status move its evidence supports). It does not file follow-up cards, comment on, or move any other card; it reports the gap to the parent.
- Tell it to run the idempotency check first, write the event comment before its turn ends, and move only a status that exists and that its evidence supports.
- Hand over the write mechanics from `references/linear-write-mechanics.md`, and state the public-safety rule for any `Public roadmap` card in scope.
- The parent opens the feature PR and moves each carried card to `In Review`. A subagent reports its branch and head SHA, not a PR URL; it does not push, open a PR, merge, or rebase.
- Require the report to carry branch, base, head SHA, commits, files changed, verification commands and results, evidence (txids, run URLs, error strings), open items, any gap that needs a follow-up card with the evidence for it, and every Linear write made: comment ID or URL, status before → after, links added.

On report, the parent reads back every write: `list_comments` for the comment, `get_issue` for status and attachments, `get_project` after a project update. Check the comment against the evidence, the status against the Status Rules, the content against public safety, and the card for duplicates. Check that nothing landed outside the assigned card: no follow-up card, no comment on another card. Correct or reconcile whatever does not hold in the same pass, and file any follow-up card the reported gap requires. A subagent's summary is not evidence that its write is accurate; the read-back is. The parent remains accountable for the board.

The reference [`references/board-operations.md`](references/board-operations.md) carries these handoff and read-back checks alongside concurrent-writer, subissue, follow-up, and publication-label rules. Read it before dispatching subagents.

## Concurrent Sessions and Other Writers

The user may run side conversations that also write to Linear. Treat another session's comment as a claim, verify its links and evidence before skipping a write, never edit another writer's comment, and do not race its status changes. Full rules are in [`references/board-operations.md`](references/board-operations.md).

## Resolve the Target First

Use this order:

1. An explicit issue URL or `<TEAM>-###` identifier in the request.
2. The current branch name: `git branch --show-current` → `<owner>/<team>-353-...` → `<TEAM>-353`.
3. A `<TEAM>-###` trailer in the commits being reported: `git log --format=%B <range>`.
4. A Linear issue or project link in the PR body.
5. The project named in the request.
6. `list_issues(query=<repo|package|title>)`, but only if the match is unambiguous.

Never guess a target. If the match is ambiguous, ask once and record the chosen target in the first comment. If no target exists, report the work in the final answer and ask which card should own it. Do not write to a random project.

Read the target before writing:

- `get_issue(id, includeRelations: true)`: done-when, due date, status, relations.
- `list_comments(issueId)`: the latest state and what has already been recorded.
- `list_issue_statuses(team)` and `list_issue_labels(team)`: only use names that exist.
- `get_project(projectId)`: target date and project state, if the work is project-level.

The issue's own done-when is the only legitimate source of Done. The due date and project target date are the roadmap source of truth.

## Read in One Pass

Board-wide reads are a common source of noise and latency. Read once and reuse:

- For board facts, call `list_issues` once with an explicit `fields` list (for example `id`, `title`, `status`, `statusType`, `projectId`, `updatedAt`) and filter by `project` or `team`. Do not walk a board one `get_issue` at a time.
- `list_issues` does not return relations. Call `get_issue(id, includeRelations: true)` only for the cards whose relations change the answer; do not fetch every card to audit the graph.
- Emit independent reads in one turn (several tool calls together) rather than one read per thought. Reuse the results for the rest of the session; do not re-fetch an issue you already read.
- Read comments only for the target card and the cards you are about to write to.

## Available Scripts

- **`scripts/collect-evidence.py`**: a read-only snapshot of the facts a worklog comment needs: branch, head, base/merge-base, commits, working tree, PR, tag/release, package version, and npm dist-tags. It never writes to Linear.

  ```bash
  python3 scripts/collect-evidence.py --repo <path> [--issue TEAM-###] [--json]
  ```

  Run it before writing the comment. Use `--json` when you want to hand the result to another tool. Use `--help` for the full interface.

The evidence collector path is `scripts/collect-evidence.py`, with `references/evidence-recipes.md` as the manual fallback and interpretation guide.

## Detailed References

- Read [`references/linear-write-mechanics.md`](references/linear-write-mechanics.md) before the first Linear write in a session, or when a write is rejected, an attachment is dropped, or a description patch fails.
- Read [`references/board-operations.md`](references/board-operations.md) before dispatching subagents, creating subissues or follow-up cards, applying publication labels, or when side sessions may be active.
- Read [`references/delivery-and-cleanup.md`](references/delivery-and-cleanup.md) before merging or closing a card, deleting branches or worktrees, at a wave boundary, or when parking work.
- Read [`references/templates-and-gotchas.md`](references/templates-and-gotchas.md) when writing a comment or body, or before ending a turn.
- Read [`references/evidence-recipes.md`](references/evidence-recipes.md) when the collector is unavailable, when a release asset needs verification, or when interpreting an odd PR/release/npm result.

## Status Rules

| Event | Status |
|---|---|
| Branch created or first commit pushed; work started | `Todo` → `In Progress` |
| PR opened or updated and verification is recorded | `In Progress` → `In Review` (if the team has that state) |
| PR merged, every done-when criterion true and verified on the remote | `Done`; for a multi-PR card, only when the final PR merges |
| PR merged, but a done-when criterion is still open | Stay `In Progress` or `In Review`; comment the open items |
| Done-when includes a consumer pin, release, or deploy | Do not close until that evidence exists, unless the user explicitly delegates it; record the delegation and name the owning cards |
| A Done card's criterion is found unmet | Reopen it; a green card suppresses the work an open one would expose |

`In Progress` starts when the branch or worktree is created, or when a subagent is dispatched, not when the PR opens. A card that says `Todo` while an agent is working in a worktree misreports the active set.

Never mark `Done` for "code written". Done requires the card's own observation, on the remote, with a link. A local branch, a local test run, or a green build that has not produced the published artifact is not Done.

In a multi-card feature, the feature PR opens once for all cards it carries. Each carried card moves to `In Review` when the feature PR opens and its verification is recorded, and closes only when the feature PR merges and the card's own done-when is verified. If a merge auto-closes a card whose criterion is unmet, reopen it and comment the open items.

Default rulings:

- A PR merged into the default branch closes its linked issue in the same pass when the done-when is met.
- A port PR open against a draft base is `In Review`, not `Done`.
- A library card whose remaining criterion is consumer pinning may stay `Done` only when the pin is explicitly delegated in a comment naming the consumer cards.
- Target dates are accurate because the roadmap consumes them. When a description disagrees, fix the description, not the date.

For merge claims, bulk notices, and asking for a ruling, read [`references/board-operations.md`](references/board-operations.md).

## What to Log, and When

One comment per externally visible event, not per file edit or WIP commit.

1. **Pushed commit range / PR opened:** one comment with the branch, base, head SHA, PR URL, what changed, the verification commands and results, and what remains open.
2. **PR merged:** one comment with the PR number, merge/squash commit SHA, the final default-branch SHA, and the tag or release that contains it, if any. Close the issue in the same pass if its done-when is satisfied, and clean up the branch per [`references/delivery-and-cleanup.md`](references/delivery-and-cleanup.md).
3. **Release / tag / npm publish / deploy:** one comment with the tag and commit, the workflow run URL and conclusion, the assets or package version, and what was verified on the published artifact, not just the build.
4. **Gap or out-of-scope work:** one comment plus a follow-up card in its owning project (see Follow-Up Cards in [`references/board-operations.md`](references/board-operations.md)), unless the user has said not to create cards. A gap a subagent reports is filed by the parent, not the subagent.
5. **Project milestone:** a project status update via `save_status_update`, not a comment on every issue.
6. **Subagent report:** the subagent's own comment and status move are the record; the parent verifies them by read-back against the report and the evidence, and files any follow-up card the reported gap requires.

Write the comment before ending the turn in which the event happened. Do not defer it to a future session, and do not rely on a GitHub integration to create the record: a PR that is not auto-linked is still work that happened.

## Idempotency and Read-Back

Before writing, `list_comments` and search for the SHA, tag, PR URL, or run URL. If it is already recorded, do not duplicate it. If your own earlier comment is materially wrong, update it by ID or append a correction; never edit someone else's comment.

After writing, read back:

- `get_issue` for status, attachments, and the updated state.
- `list_comments` for the new comment.
- `get_project` after a description patch.

Read the write response's `warnings`; link attachments can be silently dropped when rate-limited. Retry in small batches, then re-read and diff the attachments against what you intended.

## Public Safety

A card carrying a public-facing label may be rendered publicly. Keep comments factual, public-safe, and free of secrets, tokens, internal hostnames, and personal data. Redact anything that exposes internal infrastructure when the card is public. When in doubt, write as if the reader is outside the organization.

## End-of-Turn Checklist

- [ ] Target issue resolved, not guessed
- [ ] Status and done-when read; done-when representation chosen (checklist or subissues, not both)
- [ ] `scripts/collect-evidence.py` run, or the manual recipes followed
- [ ] Event comment written with links and evidence; status moved only to what the evidence supports
- [ ] Parent opened the feature PR from the branch carrying the card's work; carried cards moved to `In Review`; each subagent write read back and verified
- [ ] Multi-PR card reopened after each intermediate merge and closed only on the final PR, with each reopen recorded as an event comment
- [ ] Follow-up classified and placed in its owning project/initiative, not by convenience; relations reflect dependency
- [ ] Read-back confirms the write; no duplicate, no secret, no body rewrite
- [ ] Other sessions' comments verified, not trusted; every merge in a bulk notice verified against the forge
- [ ] Wave-boundary sweep run before "the board is current" or a handoff; merge or supersession cleanup done and verified against the branch it merged into
- [ ] Remote branch for a standalone card left at its rebased tip while it carries review evidence; feature branch deleted only after its PR lands and the Steward rules it
- [ ] Worktrees matched to a card and removed before their branch; wave-close cleanup reconciled card links and work orders
- [ ] Parked work has a resume block; closed cards' decisions and questions have owners
- [ ] Decision packages used for unmeetable done-whens; publication labels applied at both levels with read-back when a public surface is in scope
- [ ] Review posture stated, and factual defects proposed as exact writes

The full checklist, templates, and gotchas are in [`references/templates-and-gotchas.md`](references/templates-and-gotchas.md).
