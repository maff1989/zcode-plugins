# zdrift

ZCode plugin that catches execution drift at the Stop boundary. Drift is a
done-claim that is not backed by an accounting of the required work: the hook
reconciles what a session (or a dispatched wave of subagents) claims against
machine-checkable evidence, and blocks the stop when the books do not
balance.

The Stop hook is the enforcement arm. The PostToolUse hook keeps a ledger of
tool events so command claims can be validated as evidence. The `drift-check`
skill explains the flow to parent and subagents. No daemon, no MCP server,
Node built-ins only, macOS and Linux.

## Install

1. **Plugin Marketplace -> Add -> Add Plugin Marketplace**, paste this
   repository's root directory (the one containing `marketplace.json`).
2. **Personal -> maff1989-plugins -> zdrift -> Install**.
3. Start a new session in a repository that has `.zcode/drift.json` (or a
   `package.json`; see Arming below).

## Arming

zdrift arms itself for a repository when either:

- `.zcode/drift.json` exists (explicit opt-in), or
- the repository has a `package.json` (defaults mode).

With no drift.json, defaults apply: `verify` comes from the package.json
`scripts.verify` entry, `base` from `origin/main` or `main`, everything is in
scope except `forbidden_paths`, and no ports are watched. Repositories with
neither file, and directories that are not git repositories, are left alone:
the Stop hook passes silently. Once the plugin is enabled, every new session
in any repository with a package.json is subject to the checks; disable the
plugin in Settings -> Plugins to suspend that.

## Waves and work orders

A wave is a batch of distributed work (Linear cards today) that the parent
compiles into machine-readable artifacts before dispatch:

- **Work order** `.zcode/drift/orders/<id>.json`, one per card:

```json
{
  "id": "ZDR-41",
  "intent": "Add the settings page.",
  "dispatch": "subagent",
  "base": "main",
  "done_when": [
    { "type": "files", "expect": ["app-new/settings/**"], "mode": "any" },
    { "type": "command", "cmd": "npm run verify" },
    { "type": "report", "require": "subagent_verified" }
  ]
}
```

- **Wave manifest** `.zcode/drift/wave.json`:

```json
{ "wave": "w-1", "status": "in_progress", "base": "main",
  "orders": [".zcode/drift/orders/ZDR-41.json"] }
```

The parent embeds a dispatch tag (`[zdrift-order:<id>:<hash>]`, printed by
`zdrift check --order <path>`) in each subagent's prompt. The tag binds the
dispatch to that exact order text: editing an order after dispatch blocks the
stop. A repository without a wave manifest is plan-less and the wave check
skips.

## The five checks

1. **Verify (evidence).** The hook does not re-run repo verification;
   repository standards and upstream CI own that. If the report claims a
   verify command passed, a ledger Bash run of it must exist, clean and
   untruncated, with no tool event of any kind recorded after it (run the
   verify command last). Set `verify_at_stop: true` in drift.json to restore
   Stop-time execution for repositories without a CI gate.
2. **Processes.** Every live process whose working directory is inside the
   worktree is inspected, plus every listener on the configured ports. A
   process blocks the stop when it listens on a configured port or was
   started from worktree files (its command references the worktree). Other
   in-worktree processes, such as host MCP helpers that inherited the session
   directory, are reported as notes only. zdrift never kills by default:
   `zdrift clean` reports, `zdrift clean --kill` sends SIGTERM, waits, then
   SIGKILL, and only ever touches processes whose working directory is inside
   the worktree. PID 1, the ZCode process, the user's shell, the hook's own
   ancestors, and anything matching ZCode tooling by command are protected.
3. **Scope.** Changed and untracked files (against `base` and the working
   tree) must stay inside `allowed_paths` and outside `forbidden_paths`.
   Deleting a test file (`**/*.test.*`, `**/*.spec.*`, `tests/**`) blocks
   unless the report carries a `boundary_test` note with the reason.
4. **Report.** `drift-report.json` at the worktree root is required, with
   `session`, `head`, `base`, `verify`, `files`, `processes`, `open_items`,
   `subagents` when the Agent tool was used, and `orders` when a wave exists.
   The `head` must equal `git rev-parse HEAD` (7+ character prefix accepted;
   null in a repository with no commits), and `files` must match the actual
   diff in both directions. The report file itself is exempt from scope noise.
5. **Wave.** Every order is done with evidence for each `done_when` clause,
   or explicitly declared open with a reason; every Agent dispatch maps to
   the order (and hash) it was handed. False accounting blocks at every stop.
   Outstanding completeness blocks only when the manifest claims
   `status: "complete"`; mid-wave stops are advisory. Dispatches without an
   order block unless declared `role: "scout"` in `report.subagents`.

The hook writes its own attestation to
`~/.zcode/drift/sessions/<session_id>/attest.json`. The report is the agent's
claim; the attestation is the hook's record.

## Commands

```
zdrift hook <event> [--block]   handle a ZCode hook event (JSON on stdin)
zdrift check [--block]          run the checks here; --block exits 2 on failure
zdrift check --order <path>     evaluate one work order (subagent self-check)
zdrift clean [--kill] [--rm]    report strays; --kill terminates them, --rm removes artifacts
zdrift status                   show the current session and last attestation
zdrift report                   generate a drift-report.json draft from the ledger
zdrift explain                  detailed failure reasons from the last attestation
```

`ZDRIFT_HOME` overrides the state directory (default `~/.zcode/drift`);
`ZDRIFT_SESSION_ID` or `ZCODE_SESSION_ID` selects the session; without one,
zdrift uses the most recent session in the same repository. The hooks invoke
the binary through `node`, so a plugin cache materialized without the
execute bit still works; when `zdrift` is not on PATH, the Stop hook's block
message shows the absolute command from the plugin cache (prefixed with
`node` when the execute bit is missing).

## Report

```json
{
  "session": "sess_...",
  "head": "9d1c0e4",
  "base": "4cb4f62",
  "verify": { "cmd": "npm run verify", "exit": 0 },
  "files": ["app-new/settings/theme.vue"],
  "processes": [],
  "open_items": [],
  "subagents": [{ "id": "agent_...", "head": null, "verified_by": "parent", "order": "ZDR-41" }],
  "orders": [
    { "id": "ZDR-41", "status": "done" },
    { "id": "ZDR-42", "status": "open", "reason": "deferred to follow-up card" }
  ]
}
```

Run `zdrift report` for a draft with `head`, `base`, `files`, order statuses,
and the ledger-backed verify result filled in, then complete `open_items`,
order reasons, and `subagents` yourself. A docs-only repository (drift.json
with `"verify": null`) carries `"verify": null`; a repository with no commits
yet carries `"head": null`.

## Limitations

- **Accounting, not semantics.** The hook proves every unit of work is
  evidenced or declared open; it cannot prove a done_when captured the card's
  intent. The parent compiles orders, and a parent that compiles dishonestly
  is outside the threat model. Work never cut into an order is invisible.
- **Subagent evidence gap.** No hook events fire inside subagents, so
  command-type evidence exists only in the parent's ledger: the parent runs
  any verify-cited command itself, after all work lands (the run the repo
  standards already mandate). Subagent-side results are report claims,
  countersigned by the parent. Subagents self-check with
  `zdrift check --order <path>` before returning.
- **Wave status is a claim.** A parent that never flips the manifest to
  `complete` stops without the completeness gate; `zdrift status` shows the
  wave still open. Orders are untracked files; they bind dispatches by hash
  at read time and are not committed history.
- **Stop budget.** After three blocks the hook writes `status: "unresolved"`
  and allows the stop; the parent must review the attestation and the diff.
- **macOS scan limits.** The cwd scan uses `lsof` and can race with
  processes that exit mid-scan (they are dropped). Processes whose command
  line embeds the worktree path, such as wrapper shells of a headless
  launch, count as worktree-referencing and block; kill them or explain them
  in `open_items`.
- **Piped checks.** Running `zdrift check | grep` can show the pipe members
  as in-worktree processes; enforcement happens at Stop, which is never
  piped.
- **Config changes are scope-checked.** Editing `.zcode/drift.json` is a real
  change: put `.zcode/**` in `allowed_paths` when config work is in scope.
- **Session store growth.** State under `~/.zcode/drift/sessions/`
  accumulates one directory per session and is not pruned automatically.

## Development

`node --test` in this directory runs the unit tests (Node 22+). The tests
build throwaway git repositories under the system temp directory.
