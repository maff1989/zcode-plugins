# ZCode plugins

A ZCode plugin marketplace for Linear workflows.

## Marketplace

- Marketplace name: `maff1989-plugins`
- Plugin: `linear-workflow` — the official Linear MCP server plus the worklog and QA workflows.

## Install

1. **Plugin Marketplace → Add → Add Plugin Marketplace**, and paste this repository's URL or a
   local checkout path.
2. **Personal → maff1989-plugins → Linear Workflow → Install**.
3. **Settings → MCP → `linear` → Open authorization**, then approve read-write access for the
   Linear workspace.
4. Start a new session so the plugin's skills, slash commands, and MCP tools load.

## Layout

| Path | Purpose |
| --- | --- |
| `marketplace.json` | Marketplace catalog |
| `linear-workflow/` | The plugin |
| `linear-workflow/.zcode-plugin/plugin.json` | Plugin manifest |
| `linear-workflow/.mcp.json` | Linear HTTP MCP server with OAuth |
| `linear-workflow/commands/` | `linear-review`, `linear-capture`, `linear-qa` |
| `linear-workflow/skills/` | `linear-worklog`, `qa` |
| `tests/` | Tests for the evidence collector |
| `docs/` | Context map, glossary, and per-context contracts |
| `Makefile` | The `verify` entry point |
| `REPO.md` | Generated structural assessment |

## Commands

- `/linear-review <project>` — read-only project review and implementation strategy.
- `/linear-capture <findings>` — capture unfiled work as Linear cards.
- `/linear-qa [description]` — conversational QA filed to Linear (GitHub fallback).

## License

MIT — see [LICENSE](LICENSE).
