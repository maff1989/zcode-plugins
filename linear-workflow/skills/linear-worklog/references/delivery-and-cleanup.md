# Delivery and cleanup

`SKILL.md` owns the delivery gate. Branch topology and the PR unit are owned by `forge-ops`; push and PR cadence, and PR text, are owned by `waves`. Read this file before merging or closing a card, deleting branches or worktrees, at a wave boundary, or when parking work.

## Branch and Worktree Cleanup

A local branch or worktree that outlives its card is a board defect with a git shape: it reports work in flight that is not. Cleanup happens in the pass that makes the claim true, not in a follow-up card. A remote branch for a standalone card is different: it is review evidence, and it stays at its rebased tip until the Steward rules otherwise. In a multi-item feature, item branches are local, merge up, and are deleted after they merge; the feature branch and its PR are the review artifact, and the feature branch is deleted only after its PR lands and the Steward rules it.

### Same pass as the event

The pass that merges, or supersedes, a PR's work deletes its local branch in the same pass with `git branch -d <branch>`. Use `-D` only after the content check below passes. Say in the card comment what was deleted.

A remote branch for a standalone card is evidence, not clutter. Leave it at its rebased tip while it carries review evidence, and delete one only when the Steward says so. In a multi-item feature, item branches are local, merge up, and are deleted after they merge; the feature branch and its PR are the review artifact, and the feature branch is deleted only after its PR lands and the Steward rules it. Apply the wave-close cleanup rules at the wave boundary. GitHub may delete a head branch automatically when its PR merges, so a missing remote ref is expected.

Do not file a cleanup card, and do not leave the local branch for a later sweep. The next session has no evidence for why it exists.

### Verify before deleting

Verify an item branch against the branch it merged into (wave branch, feature branch, or default branch), not only `origin/main`. Call that target `<base>`.

For a normal merge, `git merge-base --is-ancestor <branch> <base>` exits 0 when the branch is contained.

For a squash merge (the fleet's convention), the branch is never an ancestor. Verify the branch's own content landed instead:

```bash
git diff <base>...<branch>
```

The three-dot range shows the branch's unique changes. Confirm each is on the merged-into branch, or that a ruling superseded it. If a hunk is missing and no ruling accounts for it, stop: the deletion is a ruling.

Check the PR's state on the forge, not in memory: `gh pr view <number> --json state,mergedAt,headRefOid`. A closed PR is not a merged PR. Deleting a head branch closes an open PR, so know which of the two you intend and record which one happened.

### Superseded work

When a card's approach is replaced (a version pin, a design, a strategy), the stale PR closes through head-branch deletion only after the successor PR carries the work and the Steward rules the deletion. Comment the supersession on the old card: what was verified, what replaced it, and which sibling legs of the card remain open. Do not close the card itself unless its done-when is met or the user rules it.

### Worktrees

Run `git worktree list` at every reconciliation sweep (see Reconcile at the Wave Boundary). A worktree is legitimate while its card is `In Progress` or `In Review`. Remove it with `git worktree remove <path>` in the pass that closes or supersedes the card, before deleting its branch: a branch checked out in a worktree cannot be deleted.

A parked worktree that is still needed gets a resume block (see Parked Work and Handoffs) that names its path. A worktree with no card behind it is a board defect: find its card or surface it to the user. Do not remove it to tidy the directory.

### Deletion is a ruling

Deleting unlanded work is a ruling, not a chore. Never delete a branch or worktree whose unique content is unverified and unaccounted for, and never treat "superseded" as your own judgment: name the card and the comment that carries the ruling.

Default branches are never deleted.

### Detect, not only clean

A sweep cleans and also detects. Check `git branch -vv` for branches whose upstream is gone, list worktrees and flag any under the cache directory, and check open PRs whose head branch no longer exists (`gh pr list --state open --json number,headRefName`, then `git ls-remote --heads origin <branch>`). Record the findings in the project update the sweep already writes: what was removed, what was left, and what needs a card.

## Reconcile at the Wave Boundary

An event comment keeps one card true. It does not keep the project true. Run a reconciliation sweep at every wave boundary: when the last known PR merges, before a handoff prompt, before ending a turn with no work in flight, and whenever the user asks "what is left" or "is Linear up to date". Do not write "the board is current" from memory.

The sweep, in order:

1. Re-read every open card in the project, not just the ones touched this session.
2. Re-read every card touched this session, including Done ones, and check its outputs: decisions, questions, follow-ups, and document promises. An open decision with no card is a gap.
3. Search the repositories for claims the work invalidated: version pins, "not adopted", "TODO", tool names, and README promises. A stale claim is a card or a fix, not a note.
4. Run `git branch -vv` and `git worktree list` in every repository the project touches. Delete the local branches and worktrees whose merge or supersession already justifies it (see Branch and Worktree Cleanup); flag gone-upstream branches, worktrees with no card behind them, and open PRs whose head branch is gone. Leave remote branches for standalone cards that carry review evidence at their rebased tips unless the Steward rules their deletion. Feature branches stay until their PR lands and the Steward rules them.
5. List cards in adjacent projects whose titles contain the work's nouns (package, tool, version, surface) and check whether this session's work closed them.
6. Record the sweep on the project as a status update or a comment: what was checked, what was already true, what was filed, what branch and worktree cleanup removed or flagged, and what was left.

The sweep is not a status report. It is the pass that makes the report true.

### Wave-close cleanup

When the wave's last PR lands, close the wave with a cleanup pass, not a sweep that only reads:

- Prune every local worktree created for the wave's items with `git worktree remove <path>`, and delete each local item branch after it merges up. The feature branch and its PR are the review artifact, and the feature branch is deleted only after its PR lands and the Steward rules it.
- A remote branch for a standalone card that still carries review evidence stays at its rebased tip; delete one only when the Steward says so. GitHub may auto-delete a head branch when its PR merges, so "remote ref does not exist" during cleanup is expected, not a defect.
- Never re-push an archival branch to preserve a SHA. `refs/pull/N/head` survives for as long as the PR exists.
- Reconcile the card links and the wave's work orders after cleanup: every card points at its landed commit, and every work order is done with evidence or declared open with a reason.

## Parked Work and Handoffs

A session can end with work that is not an event yet: an unpushed branch, a held PR, a release waiting on a publisher, or a decision waiting on the user. Before ending the turn, post a resume block on the owning card:

- Branch, head SHA, worktree path, and whether it is on a remote.
- What is done and verified, with the command or URL.
- The exact next observation, and who owns it (agent or user).
- The blocker, if any, and what must not be touched.
- The date of the checkpoint.

This is a comment, not a status change. It makes the card the source of the handoff. A handoff prompt is then assembled from the cards plus a fresh repo read, never from conversation memory alone.

A handoff prompt carries: repo SHAs and worktree state, the board's open set with each card's gate, the merges and releases since the last handoff with their SHAs, the rules that bind the next session, the do-not-redo list, and one ordered next action per batch. Every claim in it is read in the session that writes it.
