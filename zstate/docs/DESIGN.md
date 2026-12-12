# zstate design

## Thesis

Agent loops must not reason from remembered state. Everything a session
believes about its environment (the branch it is on, the CI verdicts on that
branch, the processes serving the worktree, the instruction files governing
its behavior) is a recollection the moment after it is read, and every
mutation and every outside actor ages it further. zstate makes the
environment cheap to re-read: at the two moments where stale state does the
most damage, a hook queries the authoritative sources and injects a compact
snapshot into context. Hydrate-and-inject, never hydrate-and-remember.

The guarantee is freshness, not obedience. Injections are advisory text in
context; zstate never blocks, denies, or rewrites a command. A model that
ignores an injected warning is a field-data problem recorded against the
hard-deny flip criteria (see Decisions), not a gap to patch in v0.1.

## Surfaces

```text
ZCode session
  SessionStart hook        -> compact manifest (four classes, anomalies first)
  PreToolUse hook (Bash)   -> short slice before mutation and test commands

zstate CLI
  hook <event>             handle a ZCode hook event (JSON on stdin)
  show <class>             full picture for one class (vcs, ci, services, instructions)

plugin data dir
  sessions/<sid>/instruct.json   instruction baseline; sessions pruned to 20
```

No daemon, no MCP server, Node built-ins only. Both hooks spawn
`/usr/bin/env node ${ZCODE_PLUGIN_ROOT}/bin/zstate` instead of executing the
binary directly: a host may materialize the plugin cache without the execute
bit (the field observation that shaped zdrift the same way), and the
interpreter invocation is mode-independent.

## The two hook moments

**SessionStart**, no matcher: fires at every session start. The hook reads
the stdin payload, queries the four state classes, composes the manifest
(anomalies first, one screen), and injects it. This is the hydration a
session is born with, and the baseline the instruction-drift hashes are
taken against.

**PreToolUse**, matcher `Bash`: fires before every Bash call. The hook
reads `tool_input.command` and stays silent unless the command is in the
slice set:

- Mutations: `git push`, `git merge`, `git checkout`, `git rebase`,
  `git reset`, `gh pr` operations.
- Tests: `npm test`, `pnpm test`, `make test`, `pytest`, `vitest`, `jest`.

For those commands it re-queries state and injects a short slice: the facts
the command is about to act on or invalidate. Silence is the common case,
which is the point: a slice that appears marks the command as one that acts
on state. Between injections state ages; the PreToolUse moment exists
because the command about to run is both the main agent of state change and
the cheapest opportunity to re-read.

## The four state classes

| Class | Source | Notes |
| --- | --- | --- |
| VCS state | `git` plumbing, read-only | branch, HEAD, dirty paths, ahead/behind vs base, in-flight operation (merge/rebase/cherry-pick markers) |
| CI state | `gh` | latest check runs for the current branch; failing and pending runs are anomalies and lead the section |
| Service state | process scan (vendored procmini): darwin `lsof`, linux `ss` + `/proc` | listeners on project ports, dev servers started from worktree files |
| Instruction drift | file hashes | sha256 of the repository's `AGENTS.md` and `SKILL.md` files, captured at SessionStart, re-hashed at each injection moment; a mismatch is reported as drift |

Every source is queried at the moment the hook runs. Nothing is served from
a cache as current state; the only persisted artifact is the instruction
baseline (see Storage), which is an input to a later comparison, never a
rendered fact.

## Output contracts

Source of record: `zstate/docs/SPIKE.md`, observed from 14 short headless
children, one per output shape (run 2, 2026-12-12). Everything in this
section is that document's finding; zstate emits exactly the shapes it
proves out and nothing else.

### SessionStart injection

On stdout, exit 0:

```json
{"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": "<manifest>"}}
```

Observed effect (SPIKE.md section 3, case `ctx-wrapped`): the text reaches
the model as a numbered item under the heading `SessionStart hook additional
context:`. The top-level placement (`{"additionalContext": ...}`, case
`ctx-top`) reaches the model identically; zstate uses the wrapped form
because it names the event and matches the documented `hookSpecificOutput`
shape.

Proven negatives that constrain the design:

- Plain text on stdout is not delivered (case `ctx-plain`: the model
  answered NONE). There is no prose channel on this event.
- stderr is not delivered (case `ctx-stderr`: NONE). stderr cannot carry
  anything to the model, so degradation can only be silence.
- `systemMessage` beside a delivered `additionalContext` never reached the
  model's context (case `ctx-system`). zstate does not emit it.

### PreToolUse slice

On stdout, exit 0:

```json
{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "<slice>"}}
```

Observed effect (SPIKE.md section 5, case `ctx`): inject, then allow. The
command runs and the text reaches the model under the heading
`PreToolUse:Bash hook additional context:`. A `permissionDecision` of `deny`
would deliver its reason as the Bash error without running the command, and
exit 2 with stderr would do the same; both are the hard-deny channel and
v0.1 does not use them. Also proven and unused: `ask` fails a headless run
(case `pt-ask`), `allow` with `updatedInput` rewrites the command (case
`pt-updated`), plain stdout is ignored (case `pt-plain`), and stderr on
exit 1 is not delivered (case `pt-exit1`).

### Strict schema and the exit-0-always rule

When there is something to inject, stdout is exactly one JSON object with
exactly the keys shown above, and the hook exits 0. When there is nothing to
inject, the hook writes nothing and exits 0. Any internal failure (missing
binary, failed subcommand, timeout, unparseable stdin) is also silence and
exit 0: the hook never blocks a session it could not read. Non-zero exits
are reserved for a future hard-deny release.

Strictness is forced by the platform. Exit 0 with non-JSON stdout is not an
error; it is silently ignored (`pt-plain`). Sloppy output cannot fail loud,
only invisible, so the only safe output is the exact schema: an injection
either lands or does not exist.

stdin on both events is one JSON object ending in a newline, with most
identity fields present in both camelCase and snake_case spellings (SPIKE.md
sections 2 and 4). zstate reads the snake_case forms (`session_id`,
`hook_event_name`, `tool_name`, `tool_input`), matching zdrift's convention;
`tool_input.command` is the only PreToolUse field it interprets. Contract
caveats carried from the spike: SessionStart was observed only under
`source: "startup"`, and hook registration is fixed when a session starts
(the session that enables the plugin gets no hooks), so only new sessions
are covered.

## Degradation

Degradation is silence, never fabrication.

1. A source that cannot be read (binary absent, command fails, times out)
   contributes no section. Absence is the signal; nothing substitutes a
   plausible guess.
2. Failure is per class: a session with no `gh` still hydrates VCS, service,
   and instruction state.
3. Nothing to say at all (not a git repository, everything quiet): empty
   output, exit 0.
4. The hook's own errors never reach the model: stderr is proven not to be
   delivered on the paths zstate uses, and the hook exits 0 regardless.

The rule only works if absence cannot be mistaken for "nothing wrong", so
the manifest never prints placeholder text ("unknown", "n/a"): a section is
present with facts or not present at all.

## Storage

Under the plugin data dir (`ZCODE_PLUGIN_DATA` in the hook environment):

```text
sessions/<sid>/instruct.json
```

`instruct.json` is the instruction baseline: the `AGENTS.md` and `SKILL.md`
files found at SessionStart, each with its path, size, and sha256. PreToolUse
re-hashes against it without re-walking the repository, and
`zstate show instructions` reads it to report drift after the fact. The
`sessions/` directory is pruned to the 20 most recent sessions; older
session directories are deleted. Nothing else is persisted: the manifest is
composed fresh at every hook moment, because caching rendered state would
reintroduce the hydrate-and-remember failure mode into zstate's own storage.

## Decisions worth remembering

- **Injection-only in v0.1, by recorded flip criteria.** The repo root
  TODO.md ratifies this: releases stay injection-only until field data shows
  repeated incidents where a mutation proceeded despite an injected warning.
  The crisp candidates named there: push to a branch whose PR is already
  merged, under this repository's merge-then-delete-branch process. The
  spike proved the deny channel exists (`permissionDecision` deny and exit 2
  both block with a reason), so flipping later is a decision, not a
  discovery problem.
- **Hard-deny is deferred, not designed out.** The slice set is exactly the
  command set a future deny list would gate, so field data collected by the
  injections is data about the very rules a hard-deny release would enable.
- **Linear is deliberately absent.** Tracker state never gets its own
  transport in zstate: the parent snapshots card states into the wave
  manifest (`.zcode/drift/wave.json`), linear-workflow owns all Linear I/O,
  and zdrift evaluates card state against that snapshot. A second Linear
  reader inside zstate would fork board truth; the wave manifest is the
  tracker seam.
- **procmini is vendored from zdrift.** The minimal process-and-port scan is
  copied from `zdrift/lib/proc.js` (darwin `lsof`, linux `ss` and `/proc`,
  the protected-pid guards) with a provenance comment kept at the top of the
  vendored module. zstate needs listeners and worktree-referencing commands,
  not zdrift's kill machinery; vendoring keeps the plugin self-contained (no
  cross-plugin require) at the cost of a second copy that must be re-synced
  by hand if the scan logic changes.
- **Anomalies first.** The manifest is ordered by anomaly before class:
  failing or pending CI, drift hits, listeners, and dirty-tree facts lead;
  quiet sections follow or drop. One screen is the budget and the model
  reads top-down, so the first lines carry the risk.
- **v0.1 is four of a longer class list.** TODO.md records the fast-follow
  order: peer-session state first (reuses the procmini scan at SessionStart,
  attributed to worktrees, report only), then toolchain state, then TTL and
  auth expiry state.

## Accepted audit findings (repo-blueprint 2026-12-12)

Package-inside-a-repository: the following findings are accepted, not fixed,
because the files are inert or owned at the repository root. Recorded here so
a later audit pass does not "fix" them: RB005 CI (host workflow), RB009
licence (root LICENSE), RB010 CONTRIBUTING (root file), RB015 .gitignore,
RB016 .editorconfig, RB017 .gitattributes (root files), RB021 CODEOWNERS,
RB022 SECURITY.md (root), RB003 entry point (bin/zstate plus the host
Makefile). RB004 (no test infrastructure) is a detector miss: `node --test`
suite lives in test/. RB028 on the README trigger list is a detector
false positive: those command names are match data, not instructions; the
only development commands are `node --test` from zstate/ and `make verify`
from the repository root. RB029 is satisfied at the host level
(docs/CONTEXT_MAP.md and docs/UBIQUITOUS_LANGUAGE.md carry the zstate
context and terms); no package-local seed docs are created on purpose.
