---
status: accepted
---

# 0327 — Codex holds a session, with hooks approved for that start alone

[ADR-0335](0335-a-coding-agent-is-a-module-behind-one-port.md) put the agents behind one port, but Codex could only play a step of a flow. A person can now start a session with it, which needs what Claude Code already gives: a status, a conversation to go back to, and the instruction of Verdikt.

**The hooks of a session are given on its command line, with the trust Codex asks for.** Codex runs a hook only once its user approved it, by a hash kept in their settings. Verdikt never writes there and never passes `--dangerously-bypass-hook-trust`, which would also run the hooks of the project unseen. It asks `codex app-server` for the hash of its own hooks (`hooks/list`), and hands the hooks and their hashes over with `-c`: they hold for that start, and beside the approvals of the user. The answer is kept until the file of the program changes, and read ahead when the models are.

**A hook runs the command of the session.** Its text is `"$VERDIKT_COMMAND" hook <event>`, the same for every session, so its hash is too; the address and the token stay in the environment. The command posts what it read, says nothing and always ends with 0, within the two seconds Codex gives it.

**The questions Codex asks are heard, and no other call of a tool.** Its hook before a tool runs a program at each call, so it is given with a matcher that keeps `request_user_input` alone. Codex sends no hook when nobody could answer the question.

**What no hook tells is read in the conversation file.** A reply the model refused ends without a hook: the session would work for ever. Codex writes the end of the turn with its error in its file, under the id its prompt hook gave, so the host reads what was added to the file twice a second while a reply goes on, and only for an agent whose port says it leaves something out (`unhookedIn`). The same reading takes back a question Codex refused to ask. The hooks after each request of Codex 0.180 fire at each try, so they do not tell a reply that failed.

**A subagent and a conversation left behind do not speak for the session.** The hooks of a subagent carry its own id: its prompt, its stop and its file are not those of the session. Codex tells the end of every conversation of a session at its exit, so the end of one left with `/new` or `/clear` is written in the event log and changes nothing.

**A question to Codex is asked in a home of Verdikt.** The models and the hashes are read with `CODEX_HOME` on an empty folder beside the database, so reading them neither starts the MCP servers of the user nor leaves a file among theirs. Two things are read in their own home: their skills ([ADR-0330](0330-an-agent-gives-its-skills-and-the-sign-that-calls-them.md)), and their settings, for their speed, their model, their sandbox and the instructions they wrote. `developer_instructions` replaces, so Verdikt's instruction is added after theirs, or left out when theirs could not be read. `app-server` leaves there the files Codex makes in every session, so this question is asked only as a session starts, never ahead.

**The fast mode of a model is its service tier.** The models say which have it (`service_tiers`), and Verdikt passes `priority` or `default` for a model the person names, so what New task shows is what runs. The model of their own settings keeps the speed they set.

**A start never waits more than three seconds for each of these answers**, the models included. Without the hashes the session starts without hooks, and says **No status**: the last status would be a guess. It is then counted as maybe at work, when the app quits and when a flow would change the code of its task.

**Codex names its own conversation.** Verdikt cannot impose an id, so the session takes the one the first hook gives. When none ever came, resuming opens Codex's own picker instead of guessing the latest conversation of the folder.

**A locked task folder is locked by a permission profile, with no approval that could open it.** An approval lifts the sandbox of Codex for one command or one patch, so a session in a picked-up task starts with a profile of Verdikt where the folder is read only, and with the approvals of the sandbox and of its rules turned off (`approval_policy` `granular`): Codex refuses the write and asks nobody. It then cannot ask to write outside its worktree either, so the profile leaves the network open, in "Ask" the session only reads, and "Full access" is held to the worktree. The MCP servers of the user run outside the sandbox, as with Claude Code, and the person can lift the lock in the terminal with `/permissions`: it holds against the agent, not against them. Its unattended steps keep the `read-only` sandbox of [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md).

**The choices of the default agent stay where they were.** Claude Code keeps its model, effort, permission mode and fast mode in the preferences of these names, which tasks started with no page also read, and every other agent has its own row in `agentChoices`. Moving them would rewrite what every device stores for no gain; the day the default agent changes, these preferences move with it.

**Codex writes its own titles and reports, and no other agent reads the prompt of a session.** One `codex exec --ephemeral` in an empty folder, with none of the user's settings, hooks, skills nor tools, answers in a few seconds and leaves no session file. A title asks the cheapest model Codex lists, and the one Codex takes by itself when the account has not that one. Leaving the user's settings out also leaves out the server they may have named there, so with a server of their own nothing is printed rather than sent to OpenAI. An agent whose print writes no titles keeps the first line of the prompt, for a session and for the task of a flow: the prompt never goes to the account of an agent the user did not choose.

**A flow keeps its agent.** A step without `agent:` runs with Claude Code whatever agent New task proposes, and a Codex step still runs `codex exec` once.

## Consequences

- A change of the shape of `hooks/list` in a new Codex shows as No status, never as a session that does not start.
- Two earlier rules are amended: a session outside a flow no longer always runs Claude Code ([ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md)), and a prompt that starts no flow needs the agent it names, not the default one ([ADR-0335](0335-a-coding-agent-is-a-module-behind-one-port.md)).
