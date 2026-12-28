# Claude Code

Capability: tells what the Claude Code installed on this device can be started with.

`ClaudeCodeService` looks for Claude Code within 2 s: `ClaudeCodePort` looks for an executable `claude` in each folder of the agent environment's PATH and hands back what `claude --version` prints, from which the service reads the version; once the 2 s are up, no `claude --version` starts. `ClaudeCodeService.accepted()` looks again each time a session starts and answers the accepted options of the installation it finds, judged by its version and by the model's row in the last list merged with the aliases written once in `claude-models.constants.ts`; it throws `ClaudeCodeMissingException` when there is none, and `ClaudeModelNotListedException` when Claude Code gave a last list that no longer offers the model, without ever running the probe. Each search walks the PATH again and runs `claude --version` only for a file whose stamp, which `ClaudeCodePort.stamp()` reads, is not the one it last read a version for; an installation whose version could not be read keeps the effort asked (ADR-0058). Nothing runs when the host starts (ADR-0027). `ClaudeCodeService.models()` answers the last list merged with the aliases, without looking for `claude`, and runs the probe first when it is asked for a fresh list; the last list sits in `claude-models.json` beside `app.db`, and an installation too old to answer the probe leaves the aliases alone (ADR-0056). The probe also reads the user's own settings, from which a start takes the theme `auto` and the page learns that hooks are off (ADR-0059). `ClaudeCodeService.print()` asks the installation it finds for one answer, through `PrintService`, which runs one print at a time in each queue the callers name, apart from the probes, and asks nothing more of an installation that refused a flag; a print takes its answer language from whoever asks, over the one the user set for their own Claude Code; it never runs when the host starts, only when a new session asks for its short title or a user reports a problem. An isolated print adds the flags that leave out the project's settings, plugins and skills, and is never retried without one of them (ADR-0198). `ClaudeCodeService.agent()` gives all of it to the rest of Verdikt as an [agent provider](../agent-provider/GLOSSARY.md), whose `find` looks again once the shell environment is read rather than answer missing while it is still being read: `ClaudeLaunchService` turns an agent start into the arguments of `claude`, `ClaudeReportService` reads its hook calls and `ClaudeConversationService` its conversation files (ADR-0335).

## Language

**Installation**:
The executable `claude` file the agent environment's PATH leads to first, with the version it prints when it prints one.
_Avoid_: detection, setup

**Version**:
The number `claude --version` prints, which an installation may lack when the command fails or does not answer in time.
_Avoid_: build, release

**Stamp**:
The identity of an installation's executable file, which an update changes.
_Avoid_: fingerprint, checksum

**Model**:
A row Verdikt offers in the Model menu, whose value is what `--model` receives.
_Avoid_: model id, model slug

**Alias**:
One of the four short model names Verdikt offers even when Claude Code gives no list, each standing for the newest model of its family.
_Avoid_: fallback model, family name

**Older model**:
A model Claude Code still lists that no alias points to, offered apart under More models.
_Avoid_: legacy model, previous model

**Accepted options**:
The effort, the fast mode and the theme an installation takes for a choice, once narrowed to what its version, the model's row and the user's own settings allow.
_Avoid_: capabilities, launch options, flags

**Probe**:
The short exchange the host has with an installation to read its model list, which starts no session.
_Avoid_: scan, model fetch

**Model list**:
The models an installation offers, with the effort levels and the fast mode each supports.
_Avoid_: catalog, catalogue

**Last list**:
The model list the latest successful probe gave on this device, known again after a restart.
_Avoid_: cache, snapshot

**Own settings**:
What the user's Claude Code settings name, apart from what Verdikt passes at a start: their theme, and whether they turn every hook off.
_Avoid_: user config, preferences

**Print**:
One answer asked of an installation from a prompt, an instruction and the language to answer in, within the size and time its caller gives, which starts no session, uses no tool and keeps nothing.
_Avoid_: one-shot, headless run
