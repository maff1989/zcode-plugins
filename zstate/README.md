# zstate

ZCode plugin that hydrates live state into the session context. An agent
loop must not reason from remembered state: what it believes about the
branch, CI, running services, and instruction files was true when it was
read, and every moment since has been aging it. zstate injects the current
state at session start and again immediately before mutating commands.
Hydrate-and-inject, never hydrate-and-remember.

Two hooks do the work. The `SessionStart` hook emits a compact manifest of
the session's environment. The `PreToolUse` hook on Bash emits a short slice
of the same state right before mutation and test commands run. Injection is
advisory: the text lands in context and nothing is denied or blocked. The
`state-check` skill tells the model how to read it: an injection is a
snapshot, the latest injection wins, and no injection means no state.
Degradation is silence: a source that cannot be read yields no section,
never a guess. No daemon, no MCP server, Node built-ins only, macOS and
Linux.

## Install

1. **Plugin Marketplace -> Add -> Add Plugin Marketplace**, paste this
   repository's root directory (the one containing `marketplace.json`).
2. **Personal -> maff1989-plugins -> zstate -> Install**.
3. Start a new session. Hook registration is fixed when a session starts, so
   a session that was already running gets no hooks.

## What is hydrated

Four classes of state, each read from an authoritative source at the moment
the hook runs:

- **VCS state.** The current branch, HEAD, working tree cleanliness,
  distance from the base, and any in-flight git operation.
- **CI state.** A summary of the latest check runs for the current branch,
  read through `gh`.
- **Services.** Processes serving the worktree: listeners on project ports
  and dev servers started from worktree files.
- **Instruction drift.** Whether the repository's `AGENTS.md` and `SKILL.md`
  files still match the hashes taken at session start.

## The manifest

The `SessionStart` injection is compact, about one screen. Anomalous
sections come first; quiet sections stay short or drop out entirely. An
absent section means the source said nothing, not that it was skipped. When
a headline needs more than a headline, `zstate show <class>` (`vcs`, `ci`,
`services`, `instructions`) prints the full picture for one class on demand.

## The mutation slice

The `PreToolUse` hook matches Bash only and stays silent for most commands.
Before commands that mutate or act on state it injects a short slice: the
few facts the command is about to act on.

- Mutations: `git push`, `git merge`, `git checkout`, `git rebase`,
  `git reset`, and `gh pr` operations.
- Tests: `npm test`, `pnpm test`, `make test`, `pytest`, `vitest`, `jest`.

## Limitations

- **Injection is advisory.** The model can ignore injected text; nothing is
  denied or blocked. zstate informs, it does not enforce.
- **Parent sessions only.** PreToolUse hooks do not fire inside subagents,
  so the mutation guard covers parent sessions. A subagent's Bash calls run
  with no slice.
- **Absent sources are absent sections.** When `gh` is missing, not
  authenticated, or the network is down, CI sections are omitted. They are
  never reconstructed from memory or plausible guessing.
- **Drift is hash-based.** Instruction drift detects changes to the
  `AGENTS.md` and `SKILL.md` files that existed and were hashed at session
  start. Files created later are invisible, and a hash cannot judge whether
  a change matters.
- **Snapshots age.** An injection describes one moment. State changed
  between injections, by other tools or by actors outside the session, is
  invisible until the next Bash call refreshes it.

## Development

`node --test` in this directory runs the unit tests (Node 22+).
