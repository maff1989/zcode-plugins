# TODO

Last verified: 2026-12-12. Decisions here are settled scope unless marked
open. Commit changes to this file in the same PR as the work they describe,
or alone for pure decisions.

Ruled 2026-12-12: defaults-mode arming stays (any package.json repo arms);
hard-deny flip criteria ratified (two warned-then-done-it incidents); zstate
v0.1 is built as the first real wave under zdrift accounting (this repository
now carries .zcode/drift.json and the wave under .zcode/drift/, making the
plugin repo its own dogfood). `make verify` now includes the zdrift node
tests via test-node, skipped with a notice when node is absent.

## zstate (planned plugin, sibling of zdrift)

Live-state hydration for agent loops: query authoritative sources at session
start and before mutations, inject the result, never cache it as current
state. Decisions recorded 2026-12-12:

- v0.1 scope: VCS state, CI/CD state, service state (ports, listeners,
  health), instruction drift (AGENTS.md and skill hashes).
- Manifest shape: compact, roughly one screen, headline facts only; an
  `zstate show <class>` command serves detail on demand. Possible future
  expansion: adaptive sections that auto-expand when judged anomalous
  (anomaly rules to be defined when that work starts).
- Fast-follow order: peer-session state first (class 7; reuses zdrift's
  process scan at SessionStart, attributed to worktrees, report only), then
  toolchain state (class 5), then TTL and auth expiry state (class 6).
- Tracker state (class 3) never gets its own transport in zstate: the parent
  snapshots card states into the wave manifest; linear-workflow owns all
  Linear I/O. zdrift evaluates card_state against the snapshot only.
- Hard-deny PreToolUse rules: deferred. Releases stay injection-only until
  field data exists. Flip criteria: repeated incidents where a mutation
  proceeded despite an injected warning; crisp candidates identified so far
  are push to a branch whose PR is merged, and only under this repo's
  merge-then-delete-branch process.

## zdrift (merged through 0.2.0)

- done_when clause types pr_state and ci_status, evaluated via gh at Stop
  reconciliation.
- Wire `cd zdrift && node --test` into the Makefile verify target.
- scripts/check_manifests.py covers linear-workflow only; generalize to both
  plugins.
- Regenerate REPO.md after structural changes.
- Open: defaults-mode arming policy (any package.json repo arms); the
  Lotusia website repo on the Linux host is unarmed pending an explicit
  .zcode/drift.json at the git root.
