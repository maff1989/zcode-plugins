# Security policy

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: open the **Security** tab and choose
**Report a vulnerability**. Do not open a public issue for a security problem.

Include the affected version, the plugin or skill involved, steps to reproduce, and the impact
you can demonstrate. A proof of concept is welcome; a working exploit against someone else's
workspace is not.

## Scope

- The bundled skills and commands under `linear-workflow/`.
- The read-only evidence collector at
  `linear-workflow/skills/linear-worklog/scripts/collect-evidence.py`.
- The MCP configuration in `linear-workflow/.mcp.json`.
- The plugin and marketplace manifests.

The Linear service itself is out of scope; report those issues to Linear.

## Response

This is a single-maintainer project. Expect acknowledgment within 7 days and a fix or mitigation
plan within 30 days for a confirmed issue. There is no bug bounty.
