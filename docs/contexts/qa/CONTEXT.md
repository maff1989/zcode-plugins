# qa context contract

## Responsibility

Runs a conversational QA session and files each distinct problem as a durable bug. Linear is the
default tracker; GitHub issues are the fallback when the repository is tracked there.

## Owns

- `SKILL.md` — the interview, scope, tracker, and issue templates.

## Invariants

- Reproduction steps are mandatory.
- The issue describes behavior in domain language; no file paths or line numbers.
- The body is the creation record; corrections are comments.
- One issue per distinct behavior; a breakdown uses a parent and sub-issues with `blockedBy`.
- Linear state and label names come from reads, not memory.
- The tracker choice is explicit; if it is genuinely unclear, ask once.

## Contracts

Consumes: the user's description, the repository's domain language and context map when present,
the Linear MCP tools, or `gh issue create`.

Produces: Linear issues or GitHub issues, with URLs shared back to the user. It does not record
work events on existing cards; that belongs to `linear-worklog`.

## Open questions

No boundary questions are open. Whether a repository uses Linear is read at call time.
