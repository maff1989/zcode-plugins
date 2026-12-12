---
name: state-check
description: Use when you need to know where a session stands, before you act on state or report it. Read the state zstate injects and treat it as the only current state.
---

# State check

zstate hydrates session state into your context. An injection is a snapshot taken at the moment its hook ran. The latest injection is the only current state. Everything else you believe about the session is a recollection, and a recollection loses to an injection.

## What gets hydrated

1. **A snapshot, not a history.** Each injection describes the session at one moment. It does not describe how the session got there.
2. **The output of the `zstate` hook.** The hook for the event produces the state, and ZCode injects it into the context. This skill is not state. It tells you how to read state; the state itself arrives only through an injection.
3. **One copy.** A new injection replaces the one before it. Never merge two injections, and never patch an injection with something you remember.

## When

1. **Session start.** The `SessionStart` hook has no matcher, so it runs for every session start.
2. **Before every Bash call.** The `PreToolUse` hook is matched to Bash, so each Bash call brings a fresh injection ahead of the command. Calls to other tools bring none.
3. **Between injections, state ages.** The injection that precedes a Bash call cannot contain that call's effect. Neither can it contain edits made with other tools since the last injection.

## How to treat it

1. **Injected state is the only current state.** Where a recollection disagrees with the latest injection, the injection wins. Recollections include your memory of the conversation, your own earlier statements, and any summary of them.
2. **Name the source.** When you report state, report what the latest injection says. Do not report state that you cannot point to an injection for.
3. **Refresh with Bash.** If you need current state and the latest injection predates your last change, make a Bash call. The hook runs first, so the next injection is taken at the moment of the call.
4. **No injection, no state.** If no injection is in context, say so instead of reconstructing state from memory.
