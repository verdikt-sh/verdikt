---
status: accepted
---

# 0328 — Grok holds a session, with its hooks in a plugin given to that start

Grok is the third agent behind the port of [ADR-0335](0335-a-coding-agent-is-a-module-behind-one-port.md): a person starts a session with it, and a flow plays a step with it. What follows was tried on Grok 2.0.25.

**The hooks of a session are in a plugin folder given to that start.** Verdikt writes one folder beside its database, with `plugin.json` and `hooks/hooks.json`, and passes it with `--plugin-dir`, which Grok trusts for that process. Nothing goes in the settings of the user, and nothing about a session is in the folder: a hook runs `"$VERDIKT_COMMAND" hook <event>`, and the address and the token stay in the environment, as for Codex ([ADR-0327](0327-codex-holds-a-session-with-hooks-approved-for-that-start.md)). When the folder cannot be written, the session starts without hooks and says **No status**.

**The model and the effort are given in the environment.** Grok saves what `--model` and `--effort` hold as the defaults of the user, so choosing a model in Verdikt would change the `grok` of their terminal. `GROK_CONFIG` holds for one process. A resumed conversation keeps the model it started with.

**The permission modes never let Grok review for the user unless they chose it.** An interactive Grok reviews its own requests by default, even when told `--permission-mode default`. **Ask** and **Accept edits** turn that off with `GROK_AUTO_PERMISSION_MODE=false`. **Accept edits** is the ask mode with a rule that allows edits under the folder of the session, `Edit(./**)`: the `acceptEdits` mode of Grok still asks for each edit in its terminal.

**A request belongs to the last tool that started.** The notification of a permission names no tool, and Grok may end another tool at the same moment. Grok settles the permissions of parallel tools one by one, so Verdikt also subscribes to `PreToolUse`, and ties a request that names no tool to the last one started before it. Without that, a session waiting for an answer could say it is working.

**A step is one `grok --single` in a sandbox.** Nobody answers it, so it asks for nothing, and the sandbox of Grok sets its limits: `workspace`, which writes only in the folder of the step and the temporary folders, `read-only` in a locked task folder, none with full access. The `workspace` sandbox lets it reach Verdikt, so it runs the tools of the project without full access. The network stays open too.

**The closing message is the last reply of the conversation.** The JSON Schema option of Grok depends on how the user signed in, so the step is told to end with one JSON object, which is read from its conversation file. A reply that holds none ends the step as one that left no closing message. The prompt of a step says to record its outputs with a command, so both unattended agents are told that this message records them instead, and that the line which ends a step goes at the end of its `reply`: without that, a step kept from the command did not say it was done.

**A fork takes the name Grok gives.** Verdikt names a new conversation, but Grok refuses a name for a fork: the session takes the one its first hook gives.

**The tokens come from the file Grok counts a conversation in.** `usage.json` has one entry for each turn, written when the turn ends, and a fork copies the ones of its parent, so an entry is counted by its id. An entry adds up the calls of its turn, while Grok asks the double from 200,000 tokens in one prompt: the prompt is estimated as the average of the turn. The prices are the ones of the public pages, a model without one there has none, and its tokens still show. Grok tells neither a fast reply nor what a compaction used, so the first is priced as a standard one and the second is missing.

**Grok writes reports, not titles.** One print takes 15,000 tokens and 8 seconds and leaves a conversation, which Verdikt deletes with Grok's own command. That is fair for a report and not for a few words, so a print says whether it writes titles, and a session of Grok keeps the first line of its prompt.

**An untrusted folder is told, never trusted.** `grok --single` skips the `AGENTS.md` of a project in a folder the user never trusted, and says nothing. Verdikt asks `grok inspect --json` before a step, writes one sentence above what the step prints when instructions are skipped, and leaves the choice to the user. A check that fails says nothing and stops nothing.

**The plugin folder never moves.** A resumed conversation keeps the plugin folders it was created with, and Grok warns when it is given `--plugin-dir` again, so a resume passes none and the folder stays beside the database across starts and updates of the app, and is rewritten in place.

## Consequences

- A folder Grok does not know is asked about in the terminal before anything runs, and the hooks start only once the user said yes.
- Grok creates empty settings files in its own home the first time it runs in a sandbox.
- Grok does not take a locked task folder in a session. What a step can ask of it is in [ADR-0329](0329-a-step-hands-its-servers-and-its-conversation-to-every-agent.md).
- A limit in tokens cannot stop a Grok step, whose tokens are known only once it ended.
- `PreToolUse` is one more process per tool, which Codex does without since its request names its tool.
