# Context map

## Contexts

| Context | Responsibility | Owns |
| --- | --- | --- |
| `linear-worklog` | Keeps a Linear board true as work happens: event comments, verified status moves, follow-ups, and reconciliations. | `linear-workflow/skills/linear-worklog/`, including the read-only evidence collector and its references. |
| `qa` | Turns conversational QA into filed bugs, Linear first with a GitHub fallback. | `linear-workflow/skills/qa/`. |
| `zdrift` | Catches execution drift at the host's Stop boundary: work-order reconciliation, process hygiene, scope, and the report. | `zdrift/` (hooks, `bin/zdrift`, `lib/`, the `drift-check` skill, tests). |
| `zstate` | Hydrates live state into the session context at start and before mutations: VCS, CI, worktree services, instruction drift. Injection-only. | `zstate/` (hooks, `bin/zstate`, `lib/`, the `state-check` skill, tests, `docs/SPIKE.md` contracts). |
| Marketplace | Distributes the plugins: manifest, versioning, install and update instructions. | `marketplace.json`, both `*/.zcode-plugin/plugin.json` files, the root README, and release tags. |

## Relationships

- **Marketplace to skills (downstream).** The marketplace ships both skills but does not read their
  content at runtime. A plugin version is the unit a host installs, so a skill change is visible to
  a host only through a version bump.
- **qa and linear-worklog (siblings).** `qa` files bugs; `linear-worklog` records work on existing
  cards. A bug filed through `qa` may become a card that `linear-worklog` later records against.
  Neither skill reads the other.
- **linear-worklog to evidence collector (owning).** The skill owns the collector; the collector
  reads git, GitHub, and npm and writes nothing.
- **zdrift to host hooks (upstream).** The host invokes zdrift's hooks at session boundaries and
  trusts their exit codes; zdrift reads only its own state directory and the repository it runs in.
- **zstate to host hooks (upstream).** The host invokes zstate's SessionStart and PreToolUse hooks
  and injects their `additionalContext` into the model's context; zstate never denies or blocks.
- **zstate to zdrift (sibling, future).** zdrift's planned `pr_state`/`ci_status` done_when types
  will gather the same way zstate's vcs/ci classes do; until then they share nothing but the
  marketplace and the procmini provenance.
- **Host to marketplace (upstream).** The host's plugin loader reads the manifests and skill files.
  It does not run the tests or read `REPO.md`.

## Open questions

- Should the marketplace publish a compatibility matrix per host version? No host has asked for
  one. Record an ADR if that changes.
