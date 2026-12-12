# zdrift design

## Goal

Catch execution drift where it matters: the moment a session claims to be
done. Drift is a done-claim not backed by an accounting of the required
work. Enforcement lives in the Stop hook, the evidence trail in a
PostToolUse ledger, the explanation in the drift-check skill, and the
distributed-work contract in waves of work orders.

The guarantee is accounting, not semantics: every unit of distributed work is
done with evidence or explicitly declared open with a reason, and every
dispatch maps to the contract it was handed. Proving that a done_when
captured the card's intent is the parent compiler's responsibility; the
parent is also the reviewer, so the trust sits with the reviewer by design.

## Surfaces

```text
ZCode session
  SessionStart hook -> sessions/<sid>/session.json
  PostToolUse hook  -> sessions/<sid>/ledger.jsonl   (Bash|Edit|Write|Agent)
  Stop hook         -> sessions/<sid>/attest.json    (exit 0 pass, exit 2 block)

zdrift CLI
  hook, check, clean, status, report, explain

repo
  .zcode/drift.json   configuration
  drift-report.json   the agent's claim
```

State lives under `~/.zcode/drift` (override with `ZDRIFT_HOME`). No daemon.

## Hook input schema

Discovered by capturing raw stdin from live sessions; both a camelCase and a
snake_case spelling of most fields are provided. zdrift reads the snake_case
forms.

### SessionStart

```json
{
  "session_id": "sess_...",
  "cwd": "/path/to/repo",
  "source": "startup",
  "mode": "yolo",
  "permission_mode": "yolo",
  "model": "...",
  "timestamp": "2026-12-11T09:17:14.605Z",
  "transcript_path": "/var/folders/.../transcript.jsonl",
  "traceId": "...",
  "turnId": "..."
}
```

`source` is one of `startup`, `resume`, `clear`, `compact`.

### PostToolUse

```json
{
  "session_id": "sess_...",
  "cwd": "/path/to/repo",
  "tool_name": "Bash",
  "tool_input": { "command": "npm run verify", "description": "..." },
  "tool_response": {
    "stdout": "...", "stderr": "",
    "exitCode": 0,
    "status": "completed",
    "timedOut": false,
    "stdoutTruncated": false,
    "stdoutBytes": 89
  },
  "tool_use_id": "call_...",
  "timestamp": "2026-12-11T09:18:24.105Z"
}
```

Tool-specific `tool_input`/`tool_response` shapes observed:

- `Bash`: `command`, `description`; response carries `exitCode`, `timedOut`,
  `stdoutTruncated`.
- `Write` / `Edit`: `file_path` (+ `old_string` for Edit).
- `Agent`: `description`, `prompt`, `subagent_type`; response carries
  `agentId`, `childSessionId`, `outputFile`, `status: "async_launched"`.

Matcher aliases: `Task` maps to `Agent`, `ApplyPatch` to `Write`/`Edit`.

### Stop

```json
{
  "session_id": "sess_...",
  "cwd": "/path/to/repo",
  "stop_hook_active": false,
  "responsePreview": "done",
  "last_assistant_message": "done",
  "toolCallCount": 1,
  "timestamp": "2026-12-11T09:18:26.971Z"
}
```

`stop_hook_active` is false on the first stop of a turn and true on every
continuation.

## Hook output contract

Verified live. A Stop hook blocks by writing the reason to stderr and exiting
with code 2; ZCode feeds the stderr text to the model as the reason and grants
a continuation. Exit 0 (or empty output) allows the stop. ZCode caps
continuations at three: after three blocks the next stop is allowed no matter
what the hook returns. zdrift keeps its own `block_count` in `attest.json`
and, once the budget is spent, writes `status: "unresolved"` and exits 0 so
the record explains why the stop went through.

All hooks spawn `/usr/bin/env node ${ZCODE_PLUGIN_ROOT}/bin/zdrift` rather
than executing the binary directly: a host may materialize the plugin cache
without the execute bit (observed in the field on Linux), and the
interpreter invocation is mode-independent. The block message mirrors this,
prefixing `node` when the binary lacks the execute bit.

SessionStart and PostToolUse hooks exit 0 with no output.

## Subagent behavior (tested)

No hook events fire inside subagents: a session that dispatches an Agent tool
call produces exactly one PostToolUse (the parent's Agent call, with
`agentId`, `childSessionId`, `outputFile`) and no events for the subagent's
own tool calls, no SessionStart, and no Stop when the subagent returns. The
parent's Stop is therefore the only enforcement point for subagent work.
Process and port scans do not care which agent spawned a process, so a
subagent's stray server is caught by the parent's Stop; a subagent's false
verify claim is caught only by the parent's own verify run and the ledger.

## Check semantics

### Waves and work orders

A wave manifest (`.zcode/drift/wave.json`, path configurable via the `wave`
config key) lists work orders compiled by the parent from the distributed
plan. Each order (`.zcode/drift/orders/<id>.json`) carries `id`, `intent`
prose, `dispatch` (`subagent` or `parent`), an optional `base`, and a
`done_when` array of clauses:

- `files`: diff entries against the order's base must match the `expect`
  patterns (`mode: "any"` needs one pattern hit, `"all"` needs every pattern
  hit).
- `command`: the parent session's ledger must contain a Bash run containing
  the command, clean and untruncated, with no tool event of any kind after
  it (last-event freshness; head-anchoring is useless because distributed
  work is typically uncommitted). zdrift's own read-only runs (check,
  explain, report, status) do not count as activity, so the recommended
  verify-then-self-check sequence does not stale its own evidence;
  `zdrift clean` does count because it mutates the worktree.
- `report`: `report.subagents` must countersign the order with `verified_by`.

The parent embeds a dispatch tag `[zdrift-order:<id>:<hash>]` (hash =
sha256 of the order file, first 12 hex) in each subagent's prompt; the
ledger's Agent entry records the tags it finds. Reconciliation:

- An order claimed `done` must pass every clause (invariant: false
  accounting blocks at every stop).
- An order declared `open` must carry a reason; at `status: "complete"` an
  honest open is legitimate accounting (consciously deferred work).
- An unaccounted order blocks only when the manifest claims `complete`;
  mid-wave stops are advisory.
- A dispatch with no tag blocks unless `report.subagents` declares it
  `role: "scout"` (read-only exploration).
- A tag whose hash differs from the current order file blocks: the contract
  was rewritten after the dispatch.
- A `dispatch: "subagent"` order claimed done must have a tagged dispatch,
  unless the report says `executed_by: "parent"` (reassignment).

Command evidence exists only in the parent ledger because subagent tool
events never reach it; the parent therefore runs any verify-cited command
itself, after all work lands, which is the run the repo standards already
mandate. Subagent results are report claims countersigned by the parent.

### Arming

`drift.json` present, or `package.json` present, and the directory is a git
repository. Otherwise unarmed: Stop exits 0 silently. Defaults mode pulls
`verify` from `scripts.verify` and blocks when absent (with instructions);
config mode treats `verify: null` as docs-only and skips the verify check. An
unparseable drift.json still counts as config mode with default values.

### Verify

Repository verification belongs to the repository standards and upstream CI;
zdrift does not execute a third run. The check validates the report's verify
claim as evidence: a ledger Bash event containing the claimed command
(forward containment only, so a short unrelated entry like `true` cannot back
`npm run verify || true`), exit code 0, untruncated output, and last-event
freshness (no tool event recorded after the run; run the verify command
last). `verify_at_stop: true` in drift.json restores Stop-time execution with
`/bin/sh -c`, timeout `min(timeout_seconds, 840)`, recording exit, duration,
sha256, and tail; a defaults-mode repo with no verify command skips with a
note instead of blocking. A docs-only config (`verify: null`) skips and the
report carries `verify: null`.

### Processes

darwin: cwd scan via `lsof -a -u <uid> -d cwd -Fn`, listeners via
`lsof -nP -iTCP -sTCP:LISTEN`. linux: `/proc/<pid>/cwd` readlinks, listeners
via `ss -ltnp` (trying `/usr/sbin/ss`, `/usr/bin/ss`, `/bin/ss`, then `PATH`).
Commands come from `ps -o pid=,ppid=,command=` (darwin) or
`/proc/<pid>/cmdline` (linux). A configured-port listener whose pid cannot be
read is kept as a note and is never a kill candidate.

Guarded, never reported or killed: pid 1, self, the hook's ancestors, its
direct children, plus anything whose command matches ZCode tooling
(`zcode`, `zcode-cli`, `ZCode.app`, `lsof`, `ps`, `ss`). Dead pids caught in
the lsof race are dropped.

Blocking: listeners on configured ports, or processes whose command references
the worktree root (physical or logical spelling). Everything else with a cwd
inside the worktree is a note: host infrastructure (MCP helpers, session
shells) inherits the session directory without being a stray. `clean --kill`
only ever signals blocking strays whose cwd is inside the worktree,
SIGTERM first, then SIGKILL after a 4 second grace.

### Scope

`git diff --name-status <base>...HEAD` plus `git status --porcelain -uall`
(individual files, not collapsed directories; the leading status columns are
significant and lines are not trimmed). Deleted test files come from `D`
statuses matched against `**/*.test.*`, `**/*.spec.*`, `tests/**`, and need a
`boundary_test` note in the report. The report file itself is exempt from
scope and files-agreement noise; the drift.json config is not (editing the
config is a real change).

### Report

Required: `session`, `head`, `base`, `verify{cmd,exit}`, `files`,
`processes`, `open_items`; `subagents` when the ledger contains an Agent
event; `orders` when a wave manifest exists (entries: `id`, `status` in
`done|open`, `reason` required when open; the wave check verifies the claims,
the validator checks the shape). `head` must equal HEAD or be a prefix of at
least 7 characters; in a repository with no commits, `head` must be null
instead. `verify.exit` must be 0, except in docs-only repositories (no
verify command configured) where `verify` must be null. `files` must match
the diff in both directions.

The CLI resolves its session by `ZDRIFT_SESSION_ID` or `ZCODE_SESSION_ID`;
without either it falls back to the most recent session whose repository
matches the current one, so cross-repo sessions never contaminate the
anti-fabrication ledger. The Stop hook only ever attests into the session
named by its input.

## Ledger entry

One JSON line per matched PostToolUse: `ts`, `tool`, `tool_use_id`,
`input_sha256` (16 hex chars of sha256), plus tool-specific fields: `command`,
`exit_code`, `timed_out`, `truncated`, `output_bytes` for Bash; `file_path`
for Edit/Write/Read; `agent_id`, `title`, `child_session`, `output_file` for
Agent.

## Attestation

`attest.json`: `status` (`clean`, `drift`, `unresolved`, `unarmed`), `head`,
`block_count`, `checked_at`, the four check results, and the verify record.

## Decisions worth remembering

- Exit code 2 plus stderr was chosen over structured JSON output because it
  is the documented, verified contract; empty stdout avoids strict-schema
  validation failures entirely.
- The three-block budget is enforced twice: by ZCode (hard cap) and by
  zdrift (unresolved status), so the record and the runtime agree.
- The anti-fabrication ledger check runs whenever a report claims a verify
  pass, not only when no fast subset exists; a fabricated claim is drift even
  when the command would pass. Containment is forward-only for the reason
  recorded in the Verify section.
- Glob patterns are gitignore-flavored, including the trailing-slash
  directory form; the report file is exempt from scope and files-agreement,
  the drift.json config is not.
- Process classification favors blocking on listeners and worktree-referencing
  commands over raw cwd presence, because real sessions run host helpers
  (MCP servers, shell wrappers) whose cwd is the session directory.
- Worktree reference matching accepts every spelling of the root: the
  physical path git reports (`/private/tmp/x` on macOS), the logical spelling
  ZCode launched from (`/tmp/x`), and the caller's cwd. The Stop hook and the
  CLI compute the same variant set, so `zdrift clean` never contradicts the
  Stop hook the way a physical-only match once did.
- Wrapper shells whose command line embeds a zcode invocation (a headless
  `zcode -p ... | grep` launcher) are protected tooling, not strays; the
  protected-command match allows whitespace before the binary name for that
  reason.
- The hook block message embeds the absolute path of the plugin cache binary;
  zdrift is not on PATH for the agent.
- v0.2.0 redefined drift from execution hygiene to work accounting. Repo
  verify stopped being executed at Stop (evidence validation only,
  `verify_at_stop` opts back in) because standards and CI already run it;
  the hook's unique value is the reconciliation nobody else can do.
- Wave completeness gates only the manifest's `complete` claim, so mid-wave
  stops stay advisory; a parent that never flips the status skips the gate,
  which `zdrift status` surfaces but nothing blocks.
