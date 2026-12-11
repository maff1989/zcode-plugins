# zdrift

ZCode plugin that catches execution drift at the Stop boundary. When a session
claims to be done, zdrift verifies the claim: the verify command really passed,
no stray process or configured port listener is left behind, the changes stay
in scope, and the drift report matches the actual repository state.

The Stop hook is the enforcement arm. It can block a stop and ask the session
to fix what it named, up to three times. The PostToolUse hook keeps a ledger of
tool events so a claimed verify run can be checked against a real one. The
`drift-check` skill explains the checks to the agent. No daemon, no MCP server,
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
scope except `forbidden_paths`, and no ports are watched. A defaults-mode repo
with no verify script blocks with instructions on how to configure one (or set
`"verify": null` for docs-only work). Repositories with neither file, and
directories that are not git repositories, are left alone: the Stop hook passes
silently. Note that once the plugin is enabled, every new session in any
repository with a package.json is subject to the checks; disable the plugin in
Settings -> Plugins to suspend that.

## Config

`.zcode/drift.json`:

```json
{
  "verify": "npm run verify",
  "fast": "npm run verify:fast",
  "base": "origin/main",
  "allowed_paths": ["app-new/**", "docs/**"],
  "forbidden_paths": [".github/workflows/**", "CODEOWNERS"],
  "ports": [3000, 43100],
  "artifacts": [".nuxt", "coverage", "*.log", "*.pid"],
  "report": "drift-report.json",
  "timeout_seconds": 600
}
```

Patterns follow gitignore conventions: a pattern with `/` is anchored to the
repository root, a pattern without `/` matches the basename at any depth, `**`
matches across directories, `*` and `?` stay within one path segment, and a
trailing `/` names a directory (`docs/` matches everything inside `docs/`).
`timeout_seconds` is the budget for one verify run; it is clamped to 840 so the
check finishes inside the Stop hook's own 900 s window.

## The four checks

1. **Verify.** The hook runs `fast` (or `verify`) itself and requires exit 0.
   A report claiming a verify pass must also match a real Bash event in the
   session ledger with a successful, untruncated result. A claimed pass with
   no matching command is a block. The report alone is never trusted.
2. **Processes.** Every live process whose working directory is inside the
   worktree is inspected, plus every listener on the configured ports. A
   process blocks the stop when it listens on a configured port or was started
   from worktree files (its command references the worktree). Other
   in-worktree processes, such as host MCP helpers that inherited the session
   directory, are reported as notes only. zdrift never kills by default:
   `zdrift clean` reports, `zdrift clean --kill` sends SIGTERM, waits, then
   SIGKILL, and only ever touches processes whose working directory is inside
   the worktree. PID 1, the ZCode process, the user's shell, the hook's own
   ancestors, and anything matching ZCode tooling by command are protected.
3. **Scope.** Changed and untracked files (against `base` and the working
   tree) must stay inside `allowed_paths` and outside `forbidden_paths`.
   Deleting a test file (`**/*.test.*`, `**/*.spec.*`, `tests/**`) blocks
   unless the report carries a `boundary_test` note with the reason. An empty
   `allowed_paths` allows everything except the forbidden set.
4. **Report.** `drift-report.json` at the worktree root is required, with
   `session`, `head`, `base`, `verify` (`cmd`, `exit`), `files`, `processes`,
   `open_items`, and `subagents` when the Agent tool was used. The `head` must
   equal `git rev-parse HEAD` (a prefix of at least 7 characters is accepted),
   `verify.exit` must be 0, and `files` must match the actual diff in both
   directions. The report file itself is exempt from scope noise.

The hook writes its own attestation to
`~/.zcode/drift/sessions/<session_id>/attest.json`. The report is the agent's
claim; the attestation is the hook's record.

## Commands

```
zdrift hook <event> [--block]   handle a ZCode hook event (JSON on stdin)
zdrift check [--block]          run the four checks here; --block exits 2 on failure
zdrift clean [--kill] [--rm]    report strays; --kill terminates them, --rm removes artifacts
zdrift status                   show the current session and last attestation
zdrift report                   generate a drift-report.json draft from the ledger
zdrift explain                  detailed failure reasons from the last attestation
```

`ZDRIFT_HOME` overrides the state directory (default `~/.zcode/drift`);
`ZDRIFT_SESSION_ID` or `ZCODE_SESSION_ID` selects the session; without one,
zdrift uses the most recent session in the same repository. When `zdrift` is not on PATH, the Stop
hook's block message shows the absolute command from the plugin cache.

## Report

```json
{
  "session": "sess_...",
  "head": "9d1c0e4",
  "base": "4cb4f62",
  "verify": { "cmd": "npm run verify", "exit": 0, "duration_ms": 42000 },
  "files": ["app-new/app/pages/index.vue"],
  "processes": [],
  "open_items": [],
  "subagents": [{ "id": "agent_...", "head": "abc1234", "verified_by": "parent" }],
  "boundary_test": "optional: reason deleted test files are gone"
}
```

Run `zdrift report` for a draft with `head`, `base`, `files`, and the
ledger-backed verify result filled in, then complete `open_items` and
`subagents` yourself. Two special shapes: a docs-only repository (drift.json
with `"verify": null`) carries `"verify": null` in the report, and a
repository with no commits yet carries `"head": null`.

## Limitations

- **Subagent claim gap.** ZCode fires no hook events inside subagents: no
  SessionStart, no PostToolUse, no Stop. A subagent's claims are only visible
  to the parent. The parent's Stop catches subagent strays (cwd and port
  scans do not care which agent spawned the process), but a subagent that
  lies about verify is caught only by the parent's own verify run and
  ledger. Have subagents run `zdrift check` before returning and record them
  in `report.subagents`.
- **Stop budget.** After three blocks the hook writes `status: "unresolved"`
  and allows the stop; the parent must review the attestation and the diff.
- **macOS scan limits.** The cwd scan uses `lsof` and can race with processes
  that exit mid-scan (they are dropped). Processes whose command line embeds
  the worktree path, such as wrapper shells of a headless launch, count as
  worktree-referencing and block; kill them or explain them in `open_items`.
  A process backgrounded in the same shell invocation that runs
  `zdrift clean` is indistinguishable from a pipeline sibling; the Stop hook
  is not affected.
- **Piped checks.** Running `zdrift check | grep` can show the pipe members
  as in-worktree processes; enforcement happens at Stop, which is never
  piped.
- **Config changes are scope-checked.** Editing `.zcode/drift.json` is a real
  change: put `.zcode/**` in `allowed_paths` when config work is in scope.
- **Attribution limits.** A configured-port listener whose pid cannot be read
  (another user's process, restricted `/proc`) is reported as a note and never
  killed. The CLI's ledger fallback only reads sessions whose repository
  matches the current one, so cross-repo sessions do not contaminate checks.
- **Session store growth.** State under `~/.zcode/drift/sessions/` accumulates
  one directory per session and is not pruned automatically.

## Development

`node --test` in this directory runs the unit tests (Node 22+). The tests
build throwaway git repositories under the system temp directory.
