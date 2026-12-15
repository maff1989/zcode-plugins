# Linear Workflow

ZCode plugin: the official Linear MCP server plus adapted `linear-worklog` and `qa` skills for
Linear-based project work.

## Contents

- `.mcp.json`: one `linear` HTTP MCP server at `https://mcp.linear.app/mcp`, read-write OAuth.
- `skills/linear-worklog`: worklog and board-truth procedure, including one-pass board reads, its
  `references/`, and the read-only `scripts/collect-evidence.py` collector.
- `skills/qa`: conversational bug filing, Linear first with a GitHub fallback.
- `commands/`: `/linear-review`, `/linear-capture`, and `/linear-qa`.

## Requirements

`linear-worklog`'s evidence collector needs Python 3.10+, git, GitHub CLI (`gh`), and npm. The
collector is read-only; all Linear writes go through the MCP tools.

## Slash commands

- `/linear-review <project>`: read-only review and implementation strategy for a project or
  initiative, using the worklog skill without its write path.
- `/linear-capture <findings>`: capture unfiled work as Linear cards.
- `/linear-qa [description]`: conversational QA, filed to Linear with a GitHub fallback.

## Install

1. **Plugin Marketplace → Add → Add Plugin Marketplace**, and paste this repository's root
   directory (the directory containing `marketplace.json`).
2. **Personal → maff1989-plugins → Linear Workflow → Install**.
3. **Settings → MCP → `linear` → Open authorization**, then approve read-write access for the
   Linear workspace in the browser.
4. Start a new session. With Tool search Local enabled, the Linear tools appear as deferred names
   and load on demand; without it, they appear in the tool list under the plugin namespace. The
   skills refer to tool basenames such as `get_project`, `list_issues`, and `save_issue`, and the
   three slash commands appear in the `/` menu.

The bundled skills only take precedence when same-named user-scope skills are disabled. If your
ZCode install already provides those copies, turn them off in **Settings → Skills** so the
plugin's adapted versions load. The user-scope copies are left untouched.

## Tool surface

ZCode's `.mcp.json` and plugin manifest server schema have no per-server tool allowlist or denylist
field, so this plugin does not ship one. Tool search Local in ZCode is the supported way to defer
the Linear tool schemas so the first model request carries no Linear schema bytes, with tools
loaded on demand.

## Authentication

OAuth is per host and per Linear workspace. Tokens refresh on a roughly 25-day window; a
`401 invalid_token` means re-authorize from **Settings → MCP**. No API key or token is stored in
this repository.

## Multiple workspaces

The plugin ships one server named `linear`. For a second workspace, add a user-scope HTTP MCP
server through **Settings → MCP → New MCP Server** (type HTTP) under a different name, for
example `linear-work`, with the same URL and OAuth settings. The equivalent configuration is:

```json
{
  "mcp": {
    "servers": {
      "linear-work": {
        "type": "http",
        "url": "https://mcp.linear.app/mcp",
        "oauth": {
          "type": "authorization_code",
          "clientName": "ZCode Linear Workflow",
          "scope": "read write"
        }
      }
    }
  }
}
```

ZCode isolates OAuth tokens by server name and URL, so the entries do not share an authorization
context. Authorize each one separately.

## Sharing with another host

Add this marketplace on the other host (repository URL or copied directory), install the plugin,
and complete the OAuth flow there. A headless host needs a browser or a forwarded callback for
the one-time authorization.

## Updating

Edit the source, bump the bundled skill's `metadata.version` in
`skills/linear-worklog/SKILL.md`, and bump
the plugin `version` in `.zcode-plugin/plugin.json` and `marketplace.json` (the two must match).
Commit on a feature branch, open a PR, and squash-merge it. Tag the merge `vX.Y.Z` with the
message `linear-workflow vX.Y.Z`. There is no changelog file; the release commit body is the
changelog entry. Then refresh the marketplace and update the installed plugin in
**Settings → Plugins**.
