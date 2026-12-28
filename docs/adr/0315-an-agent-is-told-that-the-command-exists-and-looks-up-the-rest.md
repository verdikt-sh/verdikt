---
status: accepted
---

# 0315 — An agent is told that the command exists, and looks up the rest

The command does everything a person can do in Verdikt. An agent that ignores it uses the page as an excuse, and one that receives its manual pays for it at every request.

**The agent instruction says two things.** That every action of Verdikt can be done from here, and that `verdikt help` shows what, then `verdikt help <word>` how. It names no command but the one for frictions, which was there before. The rest is read step by step, when it is needed: the nouns, the verbs of a noun, one command with its example. A refusal names the help page to read next.

**`verdikt` is on the `PATH` of the agent.** The **Agent plugin** now has a `bin/`, which Claude Code puts on the `PATH` of its shell. The same folder leads the `PATH` of a Codex session and of a script step. Nothing reaches a terminal the user opens. The command is not typed as a variable: a quoted path to expand is refused by the permission rules of Claude Code and forgotten by the agent.

**Claude Code does not ask first.** A session starts with `Bash(verdikt)` and `Bash(verdikt *)` allowed, since the host already asks for what needs a person ([ADR-0312](0312-one-question-before-the-first-write.md)); asking twice teaches to say yes. A command line that chains another program still asks for it. In a locked folder, the sandbox of Claude Code leaves `verdikt` out, which it would stop from reaching the host.

**An agent with no network writes in a mailbox.** The sandbox of Codex blocks the loopback port, and opening the network for one address is not something it offers. Its session, held by a person or run by a step, gets two folders: the client leaves a command as a file in the first, which the sandbox lets it write, and the host writes the answer in the second, which it does not. The folder names the session, so the actor comes from the door as in ADR-0311. The mailbox goes with the session. A session a person holds keeps it when its task folder is locked, since the lock covers that folder alone; a step in a locked folder has none, for it can write nowhere. The client tries the mailbox before the address of the host, which such a session also has for its hooks.

**What an agent needs is behind the agent's port.** How it learns the sentences, finds the command and reaches the host are the business of the program that starts it. When the command cannot be there, the instruction is the one of before and promises nothing.

Rejected: a skill that describes the command, whose summary costs more than the two sentences and which Codex does not read; an MCP server, whose tools all enter the first prompt and which would be a second list of what can be done; the list of nouns in the instruction, which grows with the app.

This amends [ADR-0182](0182-agents-report-frictions-through-a-plugin-the-host-writes.md), whose plugin has no `bin/`, and [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md), whose Codex session has no way to talk to Verdikt. `"$VERDIKT_COMMAND"` keeps working for the sessions and scripts that use it.
