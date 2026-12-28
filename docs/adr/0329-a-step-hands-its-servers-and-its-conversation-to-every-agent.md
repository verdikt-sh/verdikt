---
status: accepted
---

# 0329 — A step hands its MCP servers and its conversation to every agent

A flow step could give MCP servers and an earlier conversation to Claude alone. Codex and Grok do both, each with traps that fail without a word. What follows was tried on Codex 0.154.0 and Grok 2.0.25.

**An unattended run says the same things as a session.** It carries the conversation to open, the MCP servers and the hooks in the words of an **Agent start**, built once. Each agent turns them into its own arguments, or refuses with one sentence, `AGENT.CANNOT_PLAY_STEP`, which the step shows as its failure. The refusals that need the folder of the step come through `refusalIn`, before the program starts.

**The hooks of an unattended run only tell its conversation.** They give its id, its file and the moments its tokens are counted. They change no status and end no reply: the end of the program and its closing message still do that ([ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md)). A step whose agent never told its conversation cannot be gone on from, and the next step says so.

**Codex always gets its sandbox again.** `codex exec resume` without `--sandbox` forgets the one of the conversation: a read-only run resumed that way wrote in the folder. The option is passed at every start, and a test fails without it.

**The servers of Codex are options, their secret is not.** Each is one `-c mcp_servers.verdikt_<name>=…` that names the variable holding the token. The prefix keeps a server of the user with the same name whole, since Codex merges both. `default_tools_approval_mode="approve"` lets the tools that write run: with nobody to approve them, Codex refuses them in silence.

**The instruction goes in the prompt of a run that goes on.** Codex reads `developer_instructions` in a new conversation only. Grok gets it the same way.

**The servers of Grok sit in one folder the user trusts once.** Grok reads the servers of a folder given with `--add-dir` only when it trusts that folder, which can be neither the folder of the project nor one inside it. Verdikt keeps `workspaces/verdikt` in the home of Grok, as an empty repository with one folder for each conversation, because Grok trusts a whole repository but only the exact folder outside one, and its sandboxes let it write there. The files hold no secret, and one untouched for 30 days is removed. Verdikt asks `grok inspect --json`, tells the user the command, and never trusts the folder for them.

**Grok refuses what a conversation cannot change.** It keeps its first folder, its sandbox and the folders added to it, and takes no `--add-dir` later. Servers can be rewritten in a folder it already has, so a conversation started with servers can get others, and one started without any gets none. A fork in a folder Grok does not trust fires no hook, so its new name would stay unknown.

**A budget counts what the step spends.** Codex writes the tokens of each answer before the hook of its next tool, so they are counted as they come. The tokens a conversation held when the step went on from it are left out. Grok writes them once its turn ends, so it has no limit in tokens.

## Consequences

- `codex exec` still starts the servers of the user's own settings beside those of the step.
- The first Grok step with `mcp:` on a device fails until the user trusts the folder.
- **Continue** works for Codex and Grok, since it resumes the conversation of the step.
- A workflow stays Claude's own: neither of the two has any.
