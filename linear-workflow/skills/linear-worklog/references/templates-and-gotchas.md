# Templates and gotchas

Read this file when writing a comment or body, or before ending a turn.

## Templates

### Work event

```text
**<date>: <event>.**

- <branch/PR/tag + links>
- Changed: <...>
- Verified: <command, result, run URL>
- Open: <...>
```

### Merge

```text
**<date>: merged.**

- PR #<n> squash-merged as [`<sha>`](<commit url>); `<default branch>` is now `<sha>`.
- Contained in `<tag>` (<release url>).
- Local branch `<branch>` deleted. For a standalone card, `origin/<branch>` stays at its rebased tip as review evidence unless the Steward rules otherwise; GitHub may auto-delete it. A feature branch is deleted only after its PR lands and the Steward rules it.
- Open on this card: <...>
```

### Release

```text
**<date>: `<tag>` published.**

- Tag `<tag>` at `<sha>`; run <id> <conclusion>.
- Assets: <count> including `SHA256SUMS`; `<artifact>` reports `<version>`.
- Verified: <checksum, command>.
- Open: <...>
```

### Follow-up card

```text
## Symptom
...

## Anchors
- <path:line>, <run id>, <PR>

## Observed vs expected
...

## Scope / why pre-existing
...

## Home
- Project: <project> (<initiative>)
- Relationship: <relatedTo|blocks> <card> (<why>)

## Done when
- <observation, not action>
```

## Gotchas (from real reconciliations)

- A PR merged but the card is still open: close it in the same pass.
- A card is Done while its own consumer pin, release, or deploy criterion is unmet: reopen, or delegate explicitly and record it.
- A release card is closed on a green build while the release body or operator announcement is still open: keep it in progress.
- A port PR is done and open, but its base is a draft PR: `In Review`, not `Done`.
- Two commits on one issue produce two comments: one comment per event is enough; use the range.
- A comment claims a test count or a green run that was never re-run: quote the run URL or the test output.
- A description is rewritten to stay current: append a comment instead. The one exception is an explicit user ruling that the description is wrong.
- A GitHub integration did not auto-link the PR: add the link or comment yourself. The work still happened.
- A multi-PR card closed when its first PR merged: the Linear GitHub integration auto-closes a card when any of its PRs merges. Reopen the card after every intermediate merge and close it only when the final PR merges; record each reopen as an event comment so the board history explains it.
- A card in a multi-card feature closed when an intermediate merge landed while its own done-when was unmet: reopen it and comment the open items. It closes only when the feature PR merges and its own done-when is verified.
- A subagent wrote a comment the parent never verified: the board now holds an unverified claim; read back every subagent write in the same pass and correct or reconcile it.
- Two subagents commented on or moved the same card: assign disjoint cards before fan-out; the parent owns every write that crosses assignments.
- A subagent filed a follow-up card: follow-ups cross card and project scope; the parent owns them. Reconcile the card, and restate the rule in every handoff.
- A subagent moved a status its evidence did not support: verify the status against the Status Rules on read-back, not against the subagent's summary.
- A follow-up was filed in the current project because it was convenient: the project now looks responsible for engineering debt it does not depend on. Move it to the owning project and cross-link.
- A follow-up carries `blocks` while the discovering project can complete without it: downgrade to `relatedTo`.
- A card moved to another team kept its old identifier in comments: fix the links, not the history.
- A card updates both a body checklist and subissues for the same criteria, and the two disagree: the body is the creation record; update only the children and record amendments in comments.
- A subissue lives in another project, so the parent's progress now depends on work outside its scope: reparent it or replace it with a linked issue.
- A board review fetched every issue with `get_issue` to inspect relations: use `list_issues` with fields for the board and fetch relations only for the cards that change the answer.
- A parent was closed while a child was still open because team auto-close was assumed: check the children; do not assume team auto-close.
- A bulk "all merged" notice was trusted and one PR was still open with `REVIEW_REQUIRED`: enumerate the PRs and verify each against the forge.
- A side conversation's comment was treated as complete, and the facts it omitted had to come from a later handoff: verify its links and evidence before skipping a write.
- A card closed `Done` while its document still held five gaps and fourteen open questions, so the rulings had no card: give every open decision an owner before closing.
- A card said `Todo` while an agent was working in a worktree: move it to `In Progress` at dispatch or worktree creation.
- A publication label was applied to projects but not to their initiative, and the page stayed empty: the gate is two-level, and the two labels are different namespaces.
- A label write dropped unrelated labels because it sent only the new one: read the current set and write the union.
- A squash-merged branch looks unmerged because it is not an ancestor: verify the branch's unique changes with `git diff <base>...<branch>` against the branch it merged into, not ancestry alone.
- An open PR was closed as a side effect of deleting its head branch: deleting the branch closes the PR; decide which you intend, and record which one happened.
- A worktree held an unlanded re-pin that a newer version superseded: the work was real, but the ruling replaced it; comment the supersession on the card, remove the worktree, then delete the branch.
- A feature branch was deleted at wave close while its PR was still the review artifact: item branches merge up and are deleted after they merge; the feature branch stays until its PR lands and the Steward rules it.
- A standalone card's remote branch was deleted while it still carried review evidence: leave it at its rebased tip until the Steward rules otherwise.

## Quick Checklist

- [ ] Target issue resolved, not guessed
- [ ] Current status and done-when read
- [ ] Board reads batched: `list_issues` fields first; `get_issue` only where relations matter
- [ ] Done-when representation chosen: checklist or subissues, not both
- [ ] If subissues: mapping comment present, and the parent closes only after every child is Done or waived
- [ ] Disjoint cards assigned before parallel subagents start writing
- [ ] Subagent writes read back and checked against the evidence and the Status Rules
- [ ] Follow-up cards and cross-card writes stayed with the parent
- [ ] `scripts/collect-evidence.py` run, or the manual recipes followed
- [ ] Event comment written with links and evidence
- [ ] Status moved only to what the evidence supports
- [ ] Multi-PR card reopened after each intermediate merge and closed only on the final PR, with each reopen recorded as an event comment
- [ ] Multi-card feature PR lists every card it carries; each carried card moved to `In Review` when it opened and closes only when the PR merges and its own done-when is verified
- [ ] A merge that auto-closed a card whose criterion was unmet was reopened with the open items commented
- [ ] Follow-up classified and placed in its owning project/initiative, not by convenience
- [ ] Relations reflect dependency, not proximity
- [ ] Moved cards re-read, re-linked, and commented on both sides
- [ ] Read-back confirms the write
- [ ] Publication labels applied at both levels, with read-back, when a public surface is in scope
- [ ] No duplicate, no secret, no body rewrite
- [ ] Review posture stated, and factual defects proposed as exact writes
- [ ] Other sessions' comments verified, not trusted
- [ ] Every merge in a bulk notice verified against the forge
- [ ] Wave-boundary sweep run before "the board is current" or a handoff
- [ ] Merged or superseded local branch deleted in the same pass, and the card comment says what was removed
- [ ] Remote branch for a standalone card left at its rebased tip while it carries review evidence, or deleted on the Steward's ruling; the feature branch is deleted only after its PR lands and the Steward rules it
- [ ] Deletion verified against the branch it merged into (wave branch, feature branch, or default branch): ancestry for a merge, three-dot content for a squash, PR state from the forge
- [ ] `git worktree list` run; each worktree matched to a card, and removed before its branch
- [ ] Wave-close cleanup pruned the wave's worktrees and local item branches after they merged up, and reconciled card links and work orders
- [ ] Sweep recorded gone-upstream branches, cache worktrees, and open PRs with deleted heads
- [ ] Parked work has a resume block on its card
- [ ] Closed cards' decisions and questions have owners
- [ ] Decision packages used for unmeetable done-whens
