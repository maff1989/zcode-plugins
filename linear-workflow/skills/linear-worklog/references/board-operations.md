# Board operations

`SKILL.md` states the policy. Read this file before dispatching subagents, creating subissues or follow-up cards, applying publication labels, or when side sessions may be active.

## Delegation handoff and parent read-back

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

## Concurrent Sessions and Other Writers

The user may run side conversations that also write to Linear. Treat another session's comment as a claim:

- Read it, follow its links, and verify the status and evidence it asserts.
- Do not skip a write because "it is already recorded" unless the existing comment carries the evidence the card's done-when needs.
- Never edit another writer's comment. Append a correction or a note naming what you verified.
- If the other session is still active on the card, do not race its status changes. Add a short note identifying the owning session and the state you observed, or wait.
- When two sessions could write the same card, the session that owns the current work owns the card. Say which session that is in the comment.

## Status Rules extras

The Status Rules table and default rulings are in `SKILL.md`. These extras apply alongside them.

### Merge claims and bulk notices

A merge notice is a pointer, not evidence. This holds for a single PR, for "all PRs merged", and for a handoff prompt that lists merges. Enumerate the PRs this session owns, query each one for `state`, `mergedAt`, `mergeCommit`, and `headRefOid`, and confirm the default branch contains the merge commit. A closed PR is not a merged PR. A PR with `REVIEW_REQUIRED` is not mergeable by the agent. If the claim and the forge disagree, correct the record and name the still-open PR before doing anything else.

After a bulk notice, check every card that the notice could have closed. Do not close a card because the notice was plural.

### Asking for a ruling

Do not ask an open question about a done-when, a status, or a scope change. Post a decision package on the card:

- The current text, quoted.
- Why it cannot be met as written, with the evidence.
- The proposed replacement, quoted.
- What moves to which card, if anything.
- Your recommendation, labelled as yours.
- The one question the user answers.

An unsatisfiable done-when is a definition defect, not a reason to close early or to rewrite the body silently.

## Done-When: Checklist or Subissues

A done-when item is either a live body checklist or a subissue, never both. Duplicate live representations drift. When subissues are used, the parent body either keeps the original checklist as the creation record or replaces it with a pointer to the child set; either way the body is not updated and the children are the live state.

### Choose the representation

| Shape | Use |
|---|---|
| 1 to 3 tightly coupled criteria, one evidence artifact, or a single short task | Body checklist |
| 3 or more independent criteria, multiple owners or teams, or a long-running card whose per-criterion progress matters | Subissues, one level deep |

Subissues are issues: they inherit the parent's team, priority, and project, they appear in project rollups, and they get their own identifiers and comments. That is the cost. Do not create them for documentary checks that share one artifact.

### If you use subissues

1. Keep the parent body's done-when as the original contract, or replace it with a pointer in the same edit that adds the mapping comment. Do not maintain it afterwards. For a new parent, write the pointer directly; do not duplicate the criteria.
2. Create the children in the parent's project and team. A criterion owned by another project is a linked issue (`relatedTo` or `blocks`), not a child. A cross-project child makes the parent's progress depend on work outside its scope.
3. Comment on the parent with the mapping: each done-when line, the child identifier that owns it, and the evidence the child must carry.
4. Each child carries one observation and its own evidence before `Done`. Do not mark a child done on a status click or a green build that has not produced the observation.
5. The parent's `Done` requires every child `Done` or explicitly waived in a comment. Do not rely on team automation. A team with `autoCloseParentIssues` and `autoCloseChildIssues` unset will not close the parent or children automatically. A sandbox check confirmed the parent stayed `Todo` after all four children were `Done`; the close was explicit.
6. Adding, removing, canceling, or reparenting a child is an amendment. Comment why and re-check the parent's done-when. A canceled child is a scope change, not evidence of completion.
7. One level only. A child with its own checklist is a sign the parent should be a project, not a card.

Set priority, assignee, and due date explicitly. In a pilot, the MCP created a child at priority 0 and unassigned even though the parent was High and assigned; the UI's inheritance did not apply through the tool. Team and project were correct because they were passed explicitly.

### Reading the set

- Create: `save_issue(team, project, parentId=<parent>, title, ...)`.
- Read: `list_issues(parentId=<parent>)`; `get_issue` returns `parentId` but not the children.
- Update: `save_issue(id, state=...)`.
- Remove: set `parentId` to null. The MCP has no delete or archive; canceling is a status, not a deletion.

### Pilot before converting

Do not convert existing cards wholesale. Try the representation on one card, record the mapping comment, and compare the board noise and the closure discipline before adopting it for a class of work.

### Closing a card must not orphan its outputs

Before `Done`, walk the card's outputs, not only its done-when. If the card produced a decision, a question, a follow-up, or a document promise that is not actioned, give it a home: a new card, an existing card, or an explicit waiver in the closing comment. Link the output and record the mapping. A card whose deliverable is a list of open decisions is not complete when the list exists; it is complete when every decision has an owner.

## Follow-Up Cards

File a card when:

- the work is outside the issue's stated scope;
- a gap is discovered that no card owns;
- a consumer pin, verification, or release has no card.

### Classify the gap, then choose the home

A follow-up does not inherit its project from the card that discovered it. Classify the work first:

| Gap | Home |
|---|---|
| In scope, and the discovering project's done-when needs it | Same project |
| CI, build, release tooling, deployment, repo hygiene, developer workflow | The matching project under the internal engineering-operations initiative (or the workspace's equivalent) |
| A consumer pin, release, or deploy owned by another team | That team's project, cross-linked |
| A durable theme with no project | Propose a new project under the right initiative; ask the user once |

Before creating, search for an existing home: `list_issues(project=...)` for the likely project, then `list_projects` and `list_initiatives`. Never default to the current project because it is convenient. A card in the wrong project distorts project progress, hides the work from the team that should own it, and can make a roadmap project look gated by engineering debt it does not depend on. If two projects fit, ask the user once rather than guessing.

The workspace rule: an internal engineering-operations initiative exists precisely for work that "makes roadmap items true but is not itself public roadmap progress." Release, CI, deployment, and repo-hygiene gaps belong there, not on the roadmap project that surfaced them. Match the project's stated scope, not just the initiative name. If no project in that initiative covers the gap's discipline, propose a new project and ask; do not force the nearest one.

### Relationship, not dependency

- `relatedTo`: context only. Use it for a follow-up the discovering project can complete without.
- `blocks` / `blockedBy`: a real completion dependency. Use only when the other card's done-when cannot be met without this one, and say so in the body.
- If unsure, use `relatedTo`. Never add `blocks` to keep two cards near each other.

Record the home and the relationship in the follow-up body, and link the discovering card in the comment.

### Filing rules

- Status: `Todo` for a known gap, `Backlog` when it is not yet scheduled. Never `In Progress` on creation.
- Priority: the user's triage, not the priority of the card that discovered it.
- Done-when: an observation, not an action.
- Visibility: internal engineering projects may be private. Do not carry a public-facing label, an internal hostname, or customer data into one. When moving a card from a public project, re-check its labels and existing comments for public-safe content.

### Relocating a misfiled card

When a follow-up landed in the wrong place:

1. `save_issue(id, project=<home>)`. If the team changes, the identifier prefix changes, so fix every link that names the old identifier.
2. Re-read the issue; confirm project, team, identifier, labels, and relations.
3. Remove relations that imply a dependency the work does not have (`removeRelatedTo`); keep `relatedTo` when it is useful context.
4. Comment on the moved card and on the discovering card with the new home and why.
5. Do not move a real blocker without re-evaluating the blocking relation first.

If the user has said not to create cards, put the proposed title, body, and intended home in the comment and stop. The gap is still recorded; the decision to file it stays visible.

## Project Updates and Dates

- Project and issue target dates are the roadmap source of truth.
- If a description contradicts its target date, fix the description with `patch`. Name the target date and the reason in the status update. Never move the date to match prose.
- Post a project status update at a release, milestone, or completion: shipped, open, target. Keep it factual and link the evidence.

## Publication Labels

A public surface such as the Lotusia roadmap publishes only objects that are deliberately labeled in Linear. Two rules hold for every gate of this shape:

1. **Labels are two-level and namespace-separated.** Initiatives and projects each have their own label namespace, and the same display name can exist in both with different IDs. An initiative label does not label that initiative's projects, and a project label does nothing unless its initiative is labeled too. Read and write both levels.
2. **A label write replaces the whole set.** `save_project(labels=[...])` and `projectUpdate(input: { labelIds })` replace every label on the object. Read the current set, union the publication label into it, and write the union back. Sending only the new label silently drops the rest.

Mechanics:

- **Projects:** `save_project(id, labels=[...])` accepts the label name and works through the MCP. Read `labels` back from the response.
- **Initiatives:** `save_initiative(id, labels=[...])` applies initiative labels even though the tool's declared schema omits `labels`; the hosted server accepts it (verified 2026-11-26). Read `labels` back from the response. If a future server rejects the undocumented argument, apply the label in the Linear UI, or use a direct GraphQL `initiativeUpdate` with `labelIds` and a write-capable `LINEAR_API_KEY` (the roadmap `.env` key is read-only). The MCP OAuth grant remains the normal path.
- When you need IDs (a GraphQL fallback or an exact read), resolve them by name at use time (`initiativeLabels` and `projectLabels` in GraphQL, or `list_initiative_labels` and `list_project_labels` in the MCP). IDs are workspace-specific; never hardcode them. The MCP writes accept the name directly, and the object type selects the namespace.
- Read back after writing. Confirm the label name on the initiative and on every project, then let the consuming sync run. A successful mutation is not proof the public page renders: the gate may also require the parent initiative, a dated window, or a separate sync.

Never apply a publication label without an explicit ruling that the object is public. The label is the publication act.
