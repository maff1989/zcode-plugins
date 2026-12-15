# Ubiquitous language

Add a term only when the instructions, the tests, and the conversation agree on it. A term without
a shared meaning is a bug.

| Term | Meaning | Notes |
| --- | --- | --- |
| Card | The Linear issue that owns one unit of work. | Its done-when is the only legitimate source of `Done`. |
| Board truth | The property that every green card is backed by evidence on the remote. | A green card is a claim; the remote is the evidence. |
| Delivery | A card's work reaching a source branch through a merged pull request. | A worktree, a signed commit, and a green verify are preparation, not delivery. |
| Steward | The user who owns the board and merges pull requests. | Only the Steward can order a source-branch bypass or a remote-branch deletion. |
| Event | An externally visible change: push, PR open or merge, release, publish, deploy. | One comment per event, not per file edit. |
| Event comment | The card comment that records an event: branch or PR or tag, what changed, what was verified, what remains open. | Written before the turn that produced the event ends. |
| Done-when | The observation that closes a card. | An action is not a done-when; an observation is. |
| Status move | A change of card state supported by evidence. | Only names the team actually has. |
| Follow-up card | A new card for work outside the current card's scope or for a gap no card owns. | Classified and placed in its owning project, not by convenience. |
| Wave boundary | The point where the last known PR merges, before a handoff, or before a turn ends with no work in flight. | Triggers a reconciliation sweep. |
| Wave-close cleanup | The pass that prunes the wave's worktrees and local item branches after the last PR lands, then reconciles card links and work orders. | Remote branches for standalone cards stay at their rebased tips while they carry review evidence; the feature branch is deleted only after its PR lands and the Steward rules it. |
| Reconciliation sweep | The pass that re-reads open cards, touched cards, repository claims, branches, and worktrees, then records what it found. | The sweep is not a status report; it makes the report true. |
| Parked work | Work that is not an event yet: an unpushed branch, a held PR, a release waiting on a publisher, or a decision waiting on the user. | Gets a resume block on the card. |
| Resume block | The comment carrying branch, head SHA, worktree path, what is verified, the next observation, the blocker, and the date. | Makes the card the source of the handoff. |
| Supersession | Replacing a card's approach (a version pin, a design, a strategy) with work that a successor PR carries. | Closes the stale PR by head-branch deletion only after the successor carries the work. |
| Head branch | The branch a PR merges from. | Deleting it closes an open PR; know which outcome you intend. |
| Worktree | A second checkout of the repository. | Legitimate while its card is `In Progress` or `In Review`; remove it before its branch. |
| Evidence | The remote fact that proves a claim: commit, PR, run URL, release asset, published package. | A local branch or a green build is not evidence of a published artifact. |
| Ruling | An explicit user decision recorded on a card. | Required to delete unlanded work or close a card whose done-when is unmet. |
| Decision package | The comment format used to ask for a ruling on an unmeetable done-when: current text, why it cannot be met, proposed replacement, recommendation, one question. | Not an open-ended question. |
| Publication label | The Linear label that makes an object public. | Applied at both initiative and project levels; a label write replaces the whole set. |
| Public-safe | Free of secrets, tokens, internal hostnames, and personal data. | The standard for any publicly rendered card. |
| Drift | The gap between what a session claims and what the repository and process table show. | The four checks name it; they do not repair it. |
| Ledger | The per-session JSONL record of matched PostToolUse events. | Evidence for verify claims; written by the hook, never by the agent. |
| Attestation | The hook's own record of a Stop check run. | The report is the agent's claim; the attestation is the hook's record. |
| Stray | A live process in the worktree that listens on a configured port or was started from worktree files. | In-worktree host helpers are notes, not strays. |
| Boundary test | The report note that justifies a deleted test file with a reason. | Without it, deleting a test blocks the stop. |
| Work order | The machine-readable compilation of one unit of distributed work: id, intent, dispatch, done_when clauses. | Parent-authored before dispatch; the prose-to-evidence translation happens once, at compile time. |
| Wave | A batch of distributed work: a manifest listing work orders plus a status claim. | Completeness gates only the manifest's "complete" claim; mid-wave stops are advisory. |
| Dispatch tag | The `[zdrift-order:id:hash]` marker embedding a work order's identity in a subagent prompt. | Binds the dispatch to the exact order text; a rewrite after dispatch blocks the stop. |
| Accounting | The property that every work order is done with evidence or explicitly open with a reason, and every dispatch maps to its order. | What the Stop hook proves; capturing the card's intent is the parent compiler's job. |
| Hydration | Querying an authoritative source and injecting the result into context at the moment it matters. | Hydrate-and-inject, never hydrate-and-remember; degradation is silence, never fabrication. |
| Manifest | The compact (about one screen) live-state block injected at session start; anomalies first. | Detail on demand via `zstate show <class>`; absent sources yield absent sections. |
| Slice | The short injection emitted immediately before a matched mutation or test command. | The moment that would have caught the dead-branch push. |
| Instruction drift | AGENTS.md or SKILL.md files changing after the session hashed them at start. | Detected by re-hash at injection moments; surfaced as a re-read warning. |
