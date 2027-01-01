# Grok

Capability: holds a session with Grok, for a person or for a step of a flow.

`GrokService.agent()` gives Grok to the rest of Verdikt as an [agent provider](../agent-provider/GLOSSARY.md) (ADR-0335): `GrokInstallationService` finds the program, its version, its models and its sign-in, `GrokLaunchService` writes its command line and its environment, `GrokReportService` reads its hooks and `GrokConversationService` its conversation files (ADR-0328) and the **Side files** beside them, the database of the session, without which Grok does not resume, and the large outputs that database names (ADR-0356). `GrokPort` asks the program for what it knows, writes the **Hook plugin** and reads a conversation. `grok --version` runs only for a file whose stamp changed; the models are asked of `grok agent stdio`, whose first answer lists them.

The model and the effort of a start are given in `GROK_CONFIG` alone: Grok keeps the ones of its options as the user's own defaults. A step of a flow is a session like any other, which may run `verdikt` without asking, and gets the read-only sandbox of Grok in a locked task folder (ADR-0345). `GrokInstallationService.skillsIn` answers the skills of a folder, which `grok inspect --json` lists as Grok would load them, those of a project it does not trust left out, and `GrokReportService` reads the `/name` that starts a typed prompt (ADR-0330).

`GrokTokenSourceAdapter` reads the tokens in the `usage.json` Grok keeps for each conversation: one **Reply** (see [Cost](../cost/GLOSSARY.md)) for each turn and model, written when the turn ends. A fork copies the turns of its parent, under the same ids, so they count once. `GROK_PRICES` holds the public prices. `GrokPrintService` answers a **Print** (see [Agent provider](../agent-provider/GLOSSARY.md)) for a report, never for a title, and deletes the conversation it leaves. Before a step runs, `grok inspect --json` says whether the folder is an **Untrusted folder**. `GrokStepService` refuses, before a step starts, that folder, which Verdikt never trusts for the user, or one Grok does not answer about (ADR-0345), and the sandbox, the folder or the MCP servers its conversation cannot take, and keeps the ones it can in the **Servers folder** (ADR-0329).

## Language

**Hook plugin**:
The folder beside `app.db` that holds the hooks of Verdikt in the plugin format of Grok, given to one **Start** (see [Session](../session/GLOSSARY.md)) with `--plugin-dir` and the same for all of them (ADR-0328).
_Avoid_: agent plugin, extension

**Servers folder**:
The folder Verdikt keeps in the user's own home of Grok, whatever the account, for the MCP servers of its steps, one folder inside for each conversation, which the user trusts once (ADR-0329).
_Avoid_: workspace, MCP folder

**Untrusted folder**:
A folder the user never told Grok to trust, about which Grok asks before anything runs.
_Avoid_: unsafe folder, blocked folder
