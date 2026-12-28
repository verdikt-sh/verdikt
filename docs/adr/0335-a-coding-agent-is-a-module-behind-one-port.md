---
status: accepted
---

# 0335 — A coding agent is a module behind one port, read by its capabilities

Claude Code was wired into the session, the problem report, the host and the screens, and Codex could only play a step of a flow through branches of its own in the session. A third agent, or Codex for the sessions of a person, would have added a branch in each of these places.

**A coding agent is a core module that gives `AgentProviderPort`.** The port lives in the `agent-provider` module and is split by capability: finding the program, which every agent has, then its models, its interactive sessions, its unattended runs, its sign-in, its print and its cost. A capability an agent lacks is `null`, never a method that throws, so who uses it has to say what happens without it.

**What is known before anything runs is a constant in the agent's own `domain/`.** Its id, its names, its icon, its install command, its permission modes and what a flow step may ask of it are read by domains and lists that start no program. `agent.catalog.ts` lists these descriptions; the names an agent may have are the ids of that list.

**An agent costs one module and two lines.** One line in `agent.catalog.ts`, for its description, and one in `agent-provider.module.ts`, for its Nest module: the second is typed by the first, so forgetting it does not compile. A single line would have needed the domain to import a Nest module, or the ids to be plain strings no compiler checks.

**What a hook or a conversation file says is read by the agent it comes from.** The session keeps the receiver, the order of the reports and the status rules of [ADR-0053](0053-claude-code-reports-to-a-loopback-hook-receiver-opened-at-the-first-start.md), which only see the events and the facts of the port. This amends ADR-0053 where it reads the body of Claude Code in the session.

**A flow step without `agent:` stays on the agent of the task, which is Claude.** Existing flows do not change, and [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md) stands but for one rule, below: Codex runs `codex exec` once per step. Its description says so (`step.runs`), so Codex holding a session one day would not change how it plays a step.

**The page asks the host about agents by id.** `agentProvider.list` answers each agent's description and capabilities and starts nothing, `find` and `models` take the id of one agent and are called once per agent, so a program that hangs delays only its own row. This replaces the `claudeCode` procedures of [ADR-0056](0056-claude-code-models-are-read-by-a-probe-apart-from-the-search.md), whose rules on the probe stand.

**What blocks a start is the agent that start uses.** The app opens and its New task form works with any one agent installed. A prompt asks for the agent of the task, a session for its own, and a flow for the agents of the steps it plays: its start check names those that are missing, before anything is created.

**A stored agent this version does not know stays what it is.** The row is read with its name, the session keeps its conversation on the screen, and only starting it is refused. Only a row with no agent reads as Claude. This replaces the rule of ADR-0227 that a row holding an agent Verdikt does not know reads as Claude. Its conversation cannot be read again without the module of that agent, so what stays on the screen is the last screen the session kept.

**What was named after Claude Code keeps its old field, and gains a neutral one.** A friction carries `agent` and `agentVersion` in the log, on the wire and in the server's table; `claudeCodeVersion` is still written when the agent is Claude, so an older app reads the log and an older server takes the report. What was stored before agents had a name reads as `AGENT_BEFORE_NAMES`, a constant apart from the agent of a task, so changing the second never rewrites the past. The line of the friction log keeps its version 1, since a version 2 would stop an older app from reading a log both write.

**An agent whose work can be priced gives its token source and its prices together.** `cost` holds the source that reads the tokens of each reply and the public prices of the models, so the cost module knows no agent, and [ADR-0295](0295-each-reply-of-an-agent-is-a-cost-entry-estimated-at-public-prices.md) and [ADR-0302](0302-codex-tells-its-tokens-in-the-file-its-session-is-marked-in.md) stand for what Claude Code and Codex read. An agent without it shows no cost, and its sessions are not counted as missing from a total: a gap says that something should have been read. The name of a model is in the description instead, since a server gives the costs of a colleague whose agent this device may lack.

**What an agent can run of the `verdikt` command is said by the agent.** An unattended agent says whether it runs the command at all, and which permission mode leaves its network closed: Verdikt then gives that run the folders of [ADR-0315](0315-an-agent-is-told-that-the-command-exists-and-looks-up-the-rest.md) instead of the loopback address. The commands that start a session or read models take `--agent`, and use the agent that starts by default without it.

**Accounts stay behind `AccountProviderPort`.** [ADR-0298](0298-each-space-has-its-own-agent-account-and-conversations-stay-with-the-account.md) already keeps what an account is for one agent behind that port. The description of an agent now says whether it offers accounts, and each one that does brings its adapter, chosen by the agent of the account, which its rows already hold ([ADR-0334](0334-codex-and-grok-keep-several-accounts-each-in-a-home-of-its-own.md)).

**Three lint rules hold it.** `verdikt-core/agent-stays-in-its-folder` refuses an import of an agent's module from outside its folder and the two files that register it, and `verdikt-style/agent-is-read-by-capability` refuses to compare an agent with a name. `verdikt-style/agent-is-not-named` refuses the name of an agent in a text outside a short list of files that each say why. What they accept is in [`docs/agents/lint.md`](../agents/lint.md).

Set aside: plugins loaded from outside the repo, which would run code of others in the host; one protocol for every agent, such as the Agent Client Protocol, which replaces the terminal the user knows.
