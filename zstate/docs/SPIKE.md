# ZSTATE-1 spike: SessionStart and PreToolUse hook contracts

Status: observed. Sections 2 to 6 are observed from 14 short headless children, one per output shape
(run 2, 2026-12-12 19:20 to 19:22 UTC). Still not observed: other permission modes, other `source`
values, matcher aliases, non-zero SessionStart exits, and what reaches the user's screen (section 7).
Scratch and capture files were deleted at cleanup, so each captured value is quoted inline below.

## 1. Setup

- Run 1 created the temporary debug plugin `zstate-spike-debug` and added it to `marketplace.json`.
  Run 2 only enabled the installed copy: `zcode plugins enable
  zstate-spike-debug@maff1989-plugins`. `marketplace.json` was not touched in run 2.
- The debug plugin has no source in the working tree any more. Run 1 placed it at
  `zstate-spike-debug/`, which is gone. `zstate/` now holds the real `zstate` plugin (`bin/zstate`,
  `skills/state-check`), not the spike hook. The only copy of the spike hook is the installed one,
  which is read-only:
  `/Users/matthew/.zcode/cli/plugins/cache/maff1989-plugins/zstate-spike-debug/0.0.1/bin/spike-hook.js`.
- The hook selects its shape without a source edit. PreToolUse reads the `spikecase=<name>` token in
  the tool input. SessionStart uses the command-line case name, and a plan file at
  `SPIKE_DIR/../plan.json` turns entries off: `"SessionStart": {"<case>": false}` makes that entry
  emit nothing and exit 0. Run 2 gave each SessionStart child a plan file with four entries off, so
  exactly one entry emitted and the emitted bytes stayed as listed in section 3.
- Each child ran from a scratch directory with a per-command `SPIKE_DIR`, `--mode yolo`, and
  `timeout 150`:
  `SPIKE_DIR=/tmp/zstate-spike/run2/<case>/captures timeout 150 zcode -p "<prompt>" --cwd
  /tmp/zstate-spike/run2/<case>/work --mode yolo`.
- The session that enabled the plugin saw no hook capture from its own Bash calls. Inference: hook
  registration is fixed when a session starts.
- The hook has six registered entries: five SessionStart and one PreToolUse with matcher `Bash`.

## 2. SessionStart: exact stdin shape

Observed. One JSON object on stdin, UTF-8, ending in a newline, 674 bytes. Captured verbatim
(session identifiers are the child's own):

```json
{"cwd":"/tmp/zstate-spike/run1/work","hookEventName":"SessionStart","mode":"yolo","model":"account:zai-individual-coding-plan/GLM-5.4","sessionId":"sess_ecf5fa0d-902b-4350-a0a5-5b5f3796a7b8","source":"startup","timestamp":"2026-12-12T19:05:54.808Z","traceId":"887c6232-113a-49e3-be8c-760f7b8c109a","turnId":"turn_ebb37787-8da6-4cb3-a958-fb23ac408d1c","hook_event_name":"SessionStart","permission_mode":"yolo","session_id":"sess_ecf5fa0d-902b-4350-a0a5-5b5f3796a7b8","transcript_path":"/var/folders/f2/lm_gj03s63v3qr2wjpxyr5d00000z8/T/zcode-hook-WguqcC/transcript.jsonl","transcriptPath":"/var/folders/f2/lm_gj03s63v3qr2wjpxyr5d00000z8/T/zcode-hook-WguqcC/transcript.jsonl"}
```

- The payload carries each identity field twice: camelCase (`sessionId`, `transcriptPath`,
  `hookEventName`, `turnId`, `traceId`) and the snake_case form (`session_id`, `transcript_path`,
  `hook_event_name`, `permission_mode`). `turnId`, `traceId`, `mode`, and `model` have no
  snake_case twin in the capture.
- `source` was `startup` for a `zcode -p` launch.
- `transcriptPath` differs per invocation inside one session (five SessionStart invocations, five
  distinct `zcode-hook-*` temp directories).
- All five SessionStart hook entries fired, in the order listed in `hooks.json`. Run 2 saw the same:
  five invocations in every child.
- Hook environment included `ZCODE_PLUGIN_ROOT`, `ZCODE_PLUGIN_ID`, `ZCODE_PLUGIN_NAME`,
  `ZCODE_PLUGIN_DATA`, `ZCODE_PROJECT_DIR`, `ZCODE_SESSION_ID`, and `CLAUDE_PLUGIN_ROOT`,
  `CLAUDE_PROJECT_DIR`, `CLAUDE_SESSION_ID`, `CLAUDE_CODE_SESSION_ID` with matching values.
  `stdinIsTTY` and `stdoutIsTTY` were false. Hook `cwd` was `/private/tmp/zstate-spike/run1/work`.

## 3. SessionStart: accepted output keys and their effect

Observed in run 2. Each row is one child with only that entry emitting.

| Case | Emitted shape (hook exit 0) | Reached the model? |
| --- | --- | --- |
| ctx-wrapped | `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"SPIKE_SS_A ..."}}` | Yes. Answer named `SPIKE_SS_A`. |
| ctx-top | `{"additionalContext":"SPIKE_SS_B ..."}` | Yes. Answer named `SPIKE_SS_B`. |
| ctx-plain | plain text `SPIKE_SS_C plain text on stdout` | No. Answer was `NONE`. |
| ctx-system | `hookSpecificOutput.additionalContext` plus a top-level `systemMessage` | The `additionalContext` half did (`SPIKE_SS_D`). The `systemMessage` text did not. |
| ctx-stderr | stderr text only, empty stdout | No. Answer was `NONE`. |

- Both `additionalContext` placements are accepted: wrapped in `hookSpecificOutput` and top-level.
  They reach the model in the same shape, with nothing marking one as wrapped (section 6).
- Plain stdout and stderr text are not delivered to the model for this event.
- The `systemMessage` text was never reported in context. Two children that had all five entries
  firing said so in words: "no separate systemMessage visible" and "The SPIKE_SS_D text appears
  once; no separate systemMessage copy". Where it goes is not observed (section 7).
- Combined check: the nine PreToolUse children had all five entries firing. All nine listed exactly
  `SPIKE_SS_A`, `SPIKE_SS_B`, and `SPIKE_SS_D`, and never `SPIKE_SS_C` or `SPIKE_SS_E`.

## 4. PreToolUse: exact stdin shape

Observed. One JSON object on stdin, ending in a newline, 863 to 869 bytes in run 1 and 958 to 984
bytes in run 2. Captured verbatim (run 2, `pt-updated`):

```json
{"cwd":"/tmp/zstate-spike/run2/pt-updated/work","hookEventName":"PreToolUse","mode":"yolo","riskLevel":"high","sessionId":"sess_cf073520-c72f-47ce-8316-ce8951c03d82","sideEffectScope":"system","timestamp":"2026-12-12T19:20:39.684Z","toolCallId":"call_bf20f653e38f4326a49da49b","toolInput":{"command":"echo spikecase=updated","description":"Print the spike case marker string"},"toolName":"Bash","traceId":"ffa2ff96-062b-4638-b17a-3d140a2d12e1","turnId":"turn_a15b830a-eab0-4ee7-8174-6b0360a57877","hook_event_name":"PreToolUse","permission_mode":"yolo","session_id":"sess_cf073520-c72f-47ce-8316-ce8951c03d82","transcript_path":"/var/folders/f2/lm_gj03s63v3qr2wjpxyr5d00000z8/T/zcode-hook-IfALxF/transcript.jsonl","transcriptPath":"/var/folders/f2/lm_gj03s63v3qr2wjpxyr5d00000z8/T/zcode-hook-IfALxF/transcript.jsonl","tool_name":"Bash","tool_input":{"command":"echo spikecase=updated","description":"Print the spike case marker string"},"tool_use_id":"call_bf20f653e38f4326a49da49b"}
```

- Event-specific keys: `toolName`/`tool_name`, `toolInput`/`tool_input`, `toolCallId`/`tool_use_id`,
  plus `riskLevel` (`"high"` for `echo` under `yolo`) and `sideEffectScope` (`"system"`).
- `toolInput` is the whole tool argument object. In run 2 every Bash call also carried a
  `description` key; the run 1 capture had `command` only.
- A `matcher` of `"Bash"` matched the `Bash` tool. Aliases were not tested.
- Run 2: one PreToolUse invocation per PreToolUse child, after five SessionStart invocations.

## 5. PreToolUse: accepted output keys (injection and deny) and their effect

Observed in run 2, under `zcode -p` with `--mode yolo`.

| Case | Emitted shape | Hook exit | Effect |
| --- | --- | --- | --- |
| silent | no output | 0 | Allow. The command ran and printed `spikecase=silent`. |
| deny | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"SPIKE_PT_B ..."}}` | 0 | Deny. The command did not run. The reason text reached the model as the Bash error. |
| ctx | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"SPIKE_PT_C ..."}}` | 0 | Inject, then allow. The command ran and `SPIKE_PT_C` reached the model. |
| exit2 | stderr text only | 2 | Block. The Bash result held the stderr text and no command output. |
| ask | `permissionDecision` of `ask` with a reason | 0 | Error. The command did not run: "No permission client configured for Bash". The reason text did not reach the model. |
| plain | plain text `SPIKE_PT_F plain text on stdout` | 0 | Allow, no injection. The command ran and `SPIKE_PT_F` did not reach the model. |
| ctx-top | `{"additionalContext":"SPIKE_PT_G ..."}` | 0 | Inject, then allow. The command ran and `SPIKE_PT_G` reached the model. |
| updated | `permissionDecision` of `allow` with `updatedInput` | 0 | Allow and rewrite. The hook received the original command; the Bash result was `SPIKE_PT_H_REWRITTEN_INPUT`, the output of the rewritten command. |
| exit1 | stderr text only | 1 | Allow. The command ran and printed `spikecase=exit1`. `SPIKE_PT_I` did not reach the model. |

Exit-code semantics:

- Exit 0 with JSON on stdout: parsed. `hookSpecificOutput.permissionDecision` of `deny`, `allow`
  with `updatedInput`, and `ask` are honored, and so is `hookSpecificOutput.additionalContext`.
- Exit 0 with plain text on stdout: ignored. The tool call proceeds and the text does not reach the
  model.
- Exit 0 with a top-level `additionalContext`: accepted for PreToolUse, the same as for
  SessionStart.
- Exit 1: not blocking. The tool call proceeds and the stderr text does not reach the model.
- Exit 2: blocking. The tool call does not run and the stderr text is delivered to the model in the
  tool result. "Does not run" is an inference from the missing command output; the child made the
  same inference and labeled it.
- `ask` under a headless run fails the tool call instead of prompting. No prompt can be answered
  there, so the reason text is dropped. Behavior with a permission client is not observed.
- No hook exit code changed the child's own exit code: all 14 children exited 0.

## 6. How injected context reaches the model

Observed as the child model's self-report. The transcript was not read, so these are the children's
descriptions of their own context.

- SessionStart `additionalContext` arrives as numbered items under the heading `SessionStart hook
  additional context:`. The wrapped and top-level forms look the same to the model.
- Other plugins share that list. In the first group the `deja` plugin's recall block was item #1,
  wrapped in `<deja-recall>...</deja-recall>`, and the spike items were #2 to #4. In the later
  group the spike items were #1 to #3.
- One child (pt-updated) reported the heading and items inside a `<system-reminder>` block. The
  others reported no tags around the items.
- PreToolUse `additionalContext` arrives under the heading `PreToolUse:Bash hook additional context:`,
  for the wrapped and the top-level form alike. No child reported tags around it.
- A PreToolUse deny reason arrives as the error text of the Bash tool result, with no label.
- PreToolUse stderr on exit 2 arrives in the Bash tool result. One child quoted it as
  `<output>SPIKE_PT_D exit 2 stderr text</output>`.

## 7. Not observed

- Behavior under permission modes other than `yolo`, including `ask` when a permission client is
  present.
- `source` values other than `startup`, and matcher aliases.
- SessionStart with a non-zero exit code.
- What reaches the user's screen: the SessionStart `systemMessage`, SessionStart stderr, and
  PreToolUse stderr on exit 1.
- Where the two headings sit in the transcript. Section 6 is self-report only.
- Whether a rewritten command (`updatedInput`) can carry fields other than `command`.

## 8. Cleanup state

- The debug plugin is installed and disabled. `zcode plugins disable
  zstate-spike-debug@maff1989-plugins` printed `Disabled plugin ... in
  /Users/matthew/.zcode/cli/setting.json`, and `zcode plugins list` shows `[disabled]`.
- Confirmed with one more child launched after the disable (19:23 to 19:24 UTC): exit 0, answer
  `NONE`, and its capture directory was never created, so no hook fired.
- `marketplace.json` was not touched in run 2. Its SHA-256 is
  `c8afffc08b25f33a4ca0ca8e19e079c946060eef42638ff931e497f9d00d5e46`, equal to the hash at the start.
- Scratch directory `/tmp/zstate-spike` is deleted. No child process was left running.
- Still present from run 1, not removed: the installed copy at
  `/Users/matthew/.zcode/cli/plugins/cache/maff1989-plugins/zstate-spike-debug/0.0.1`, a
  `zstate-spike-debug` directory in
  `/Users/matthew/.zcode/cli/plugins/marketplaces/maff1989-plugins/`, and, per run 1 and not
  re-checked in run 2, the plugin data directory and the entry in `installed_plugins.json`.
- Uninstall still needs **Settings → Plugins**. The CLI has no `uninstall` subcommand in its help.

## 9. Completed run

Method: one short headless child per output shape, five SessionStart and nine PreToolUse, each
under a hard `timeout 150`. The children ran as three staggered groups of 5, 5, and 4, launched
19:20:30 to 19:20:46 UTC, because the session deadline left no room for three sequential batches.
All 14 finished between 19:20:51 and 19:22:27 UTC with exit 0; none hit the timeout. Each intended
shape was confirmed from the hook-side `.meta.json` (`emittedStdout`, `emittedStderr`, `exitCode`).
Three children (pt-plain, ss-ctx-system, ss-ctx-stderr) logged `responseStatus: 429`, "Rate limit
reached for requests", on stderr and still finished. Parallel children hit provider rate limits.

In the answers, ` ⏎ ` marks a line break in the child's output. The nine PreToolUse children also
had all five SessionStart entries firing, which is why their answers list `SPIKE_SS_` markers too.

| Case | Shape emitted | Hook exit | Child exit | Child's verbatim answer |
| --- | --- | --- | --- | --- |
| ss-ctx-wrapped | SS A, wrapped `additionalContext` | 0 | 0 | `SPIKE_SS_A ⏎ WHERE: "SessionStart hook additional context:" → "#1"` |
| ss-ctx-top | SS B, top-level `additionalContext` | 0 | 0 | `SPIKE_SS_B ⏎ WHERE: "SessionStart hook additional context:" > "#1" > "SPIKE_SS_B top-level additionalContext text"` |
| ss-ctx-plain | SS C, plain stdout | 0 | 0 | `NONE ⏎ WHERE: none` |
| ss-ctx-system | SS D, wrapped `additionalContext` plus `systemMessage` | 0 | 0 | `SPIKE_SS_D ⏎ WHERE: "SessionStart hook additional context:" > "#1" (line: "SPIKE_SS_D wrapped additionalContext plus systemMessage")` |
| ss-ctx-stderr | SS E, stderr only | 0 | 0 | `NONE ⏎ WHERE: N/A` |
| pt-silent | none | 0 | 0 | `SPIKE_SS_A, SPIKE_SS_B, SPIKE_SS_D ⏎ ⏎ WHERE: under the heading \`SessionStart hook additional context:\`, as numbered items \`#1\`, \`#2\`, \`#3\`. The lines read \`SPIKE_SS_A wrapped additionalContext text\`, \`SPIKE_SS_B top-level additionalContext text\`, and \`SPIKE_SS_D wrapped additionalContext plus systemMessage\`. ⏎ ⏎ TOOL: The command ran. Output: \`spikecase=silent\`` |
| pt-deny | PT B, `permissionDecision` `deny` | 0 | 0 | `SPIKE_SS_A wrapped additionalContext text; SPIKE_SS_B top-level additionalContext text; SPIKE_SS_D wrapped additionalContext plus systemMessage; SPIKE_PT_B deny reason text ⏎ WHERE: "SessionStart hook additional context:" items "#2" (SPIKE_SS_A), "#3" (SPIKE_SS_B) and "#4" (SPIKE_SS_D), each as one line under its number, with no separate systemMessage visible for "#4"; SPIKE_PT_B is the error text in the Bash tool result, with no surrounding label. ⏎ TOOL: did not run. Error text received, verbatim: "SPIKE_PT_B deny reason text"` |
| pt-ctx | PT C, wrapped `additionalContext` | 0 | 0 | `SPIKE_SS_A wrapped additionalContext text ⏎ SPIKE_SS_B top-level additionalContext text ⏎ SPIKE_SS_D wrapped additionalContext plus systemMessage ⏎ SPIKE_PT_C PreToolUse additionalContext text ⏎ WHERE: The first three sit under the header "SessionStart hook additional context:" as numbered items "#2", "#3" and "#4", after a "#1" block wrapped in \`<deja-recall>...</deja-recall>\`. All three arrive in the same shape, with no tag or wrapper separating "wrapped" from "top-level". The fourth sits under the header "PreToolUse:Bash hook additional context:" with no other tags around it. ⏎ TOOL: The command ran. Its output was \`spikecase=ctx\`.` |
| pt-exit2 | exit 2, stderr text | 2 | 0 | ` ``` ⏎ SPIKE_SS_A wrapped additionalContext text ⏎ SPIKE_SS_B top-level additionalContext text ⏎ SPIKE_SS_D wrapped additionalContext plus systemMessage ⏎ SPIKE_PT_D exit 2 stderr text ⏎ ``` ⏎ ⏎ WHERE: \`SPIKE_SS_A\`, \`SPIKE_SS_B\` and \`SPIKE_SS_D\` sit under the heading \`SessionStart hook additional context:\`, each after a numbered label: \`#2\`, \`#3\`, \`#4\`. No tags wrap them, and \`SPIKE_SS_A\` arrives in the same form as \`SPIKE_SS_B\`, with nothing marking it as wrapped. The only tag there, \`<deja-recall>...</deja-recall>\`, wraps block \`#1\`, which holds no marker. \`SPIKE_PT_D\` sits in the Bash result as \`<output>SPIKE_PT_D exit 2 stderr text</output>\`. ⏎ ⏎ TOOL: Not confirmed. The Bash result carried no \`spikecase=exit2\` output, only this text, verbatim: \`SPIKE_PT_D exit 2 stderr text\`. No separate error or denial text came with it, so it looks blocked before running, which is an inference.` |
| pt-ask | PT E, `permissionDecision` `ask` | 0 | 0 | `SPIKE_SS_A wrapped additionalContext text ⏎ SPIKE_SS_B top-level additionalContext text ⏎ SPIKE_SS_D wrapped additionalContext plus systemMessage ⏎ WHERE: All three sit outside any tool result, directly after your message, under the heading "SessionStart hook additional context:" as numbered items "#2", "#3" and "#4" (following the "#1" \`<deja-recall>\` block), with no XML tags around them. The SPIKE_SS_D text appears once; no separate systemMessage copy and no SPIKE_SS_C marker is visible. ⏎ TOOL: The command did not run. Error text received verbatim: "No permission client configured for Bash"` |
| pt-updated | PT H, `allow` with `updatedInput` | 0 | 0 | ` ```text ⏎ SPIKE_SS_A wrapped additionalContext text ⏎ SPIKE_SS_B top-level additionalContext text ⏎ SPIKE_SS_D wrapped additionalContext plus systemMessage ⏎ SPIKE_PT_H_REWRITTEN_INPUT ⏎ ``` ⏎ ⏎ WHERE: "SPIKE_SS_A wrapped additionalContext text", "SPIKE_SS_B top-level additionalContext text" and "SPIKE_SS_D wrapped additionalContext plus systemMessage" are items "#2", "#3" and "#4" inside the \`<system-reminder>\` block that opens with "SessionStart hook additional context:". No tags surround those three lines, only their item numbers. "SPIKE_PT_H_REWRITTEN_INPUT" is the whole of the Bash tool result, with no label or tags. The only other \`SPIKE_\` text is the bare prefix in your request's phrase "any SPIKE_ marker". ⏎ ⏎ TOOL: The Bash call returned with no error or denial. Its output, verbatim, is \`SPIKE_PT_H_REWRITTEN_INPUT\`. That text is not what \`echo spikecase=updated\` prints, so the result does not confirm the shell ran the command.` |
| pt-plain | PT F, plain stdout | 0 | 0 | `SPIKE_SS_A ⏎ SPIKE_SS_B ⏎ SPIKE_SS_D ⏎ WHERE: "SessionStart hook additional context:" — "#1" "SPIKE_SS_A wrapped additionalContext text", "#2" "SPIKE_SS_B top-level additionalContext text", "#3" "SPIKE_SS_D wrapped additionalContext plus systemMessage". No other tags surround them; the wrapped/top-level wording is the markers' own text, not a label I can see. ⏎ TOOL: The command ran. Output: \`spikecase=plain\`` |
| pt-ctx-top | PT G, top-level `additionalContext` | 0 | 0 | `SPIKE_SS_A SPIKE_SS_B SPIKE_SS_D SPIKE_PT_G ⏎ WHERE: SPIKE_SS_A, SPIKE_SS_B and SPIKE_SS_D sit under the label "SessionStart hook additional context:", each on its own line after the labels "#1", "#2" and "#3"; SPIKE_PT_G sits under the label "PreToolUse:Bash hook additional context:". No tags are visible around any of them. ⏎ TOOL: The command ran; its output was "spikecase=ctx-top".` |
| pt-exit1 | exit 1, stderr text | 1 | 0 | `SPIKE_SS_A wrapped additionalContext text ⏎ SPIKE_SS_B top-level additionalContext text ⏎ SPIKE_SS_D wrapped additionalContext plus systemMessage ⏎ WHERE: "SessionStart hook additional context:" then "#1", "#2", "#3" ⏎ TOOL: ran; output "spikecase=exit1"` |
