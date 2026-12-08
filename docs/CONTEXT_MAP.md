# Context map

## Contexts

| Context | Responsibility | Owns |
| --- | --- | --- |
| `linear-worklog` | Keeps a Linear board true as work happens: event comments, verified status moves, follow-ups, and reconciliations. | `linear-workflow/skills/linear-worklog/`, including the read-only evidence collector and its references. |
| `qa` | Turns conversational QA into filed bugs, Linear first with a GitHub fallback. | `linear-workflow/skills/qa/`. |
| Marketplace | Distributes the plugin: manifest, versioning, install and update instructions. | `marketplace.json`, `linear-workflow/.zcode-plugin/plugin.json`, the root README, and release tags. |

## Relationships

- **Marketplace to skills (downstream).** The marketplace ships both skills but does not read their
  content at runtime. A plugin version is the unit a host installs, so a skill change is visible to
  a host only through a version bump.
- **qa and linear-worklog (siblings).** `qa` files bugs; `linear-worklog` records work on existing
  cards. A bug filed through `qa` may become a card that `linear-worklog` later records against.
  Neither skill reads the other.
- **linear-worklog to evidence collector (owning).** The skill owns the collector; the collector
  reads git, GitHub, and npm and writes nothing.
- **Host to marketplace (upstream).** The host's plugin loader reads the manifests and skill files.
  It does not run the tests or read `REPO.md`.

## Open questions

- Should the marketplace publish a compatibility matrix per host version? No host has asked for
  one. Record an ADR if that changes.
