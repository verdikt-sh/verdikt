---
status: accepted
---

# 0344 — A step plays in a session with every agent

Codex and Grok held sessions for a person, but played each step of a flow in one run with nobody at its terminal: `codex exec` or `grok --single`, whose closing message held the reply and the outputs. A step could ask nothing, nobody could answer it or talk to it afterwards, and each new agent would have needed a second way to start, a schema for its last message and a sandbox of its own. What follows was tried on Codex 0.180.0 and Grok 2.0.25.

**A step is a session, whatever its agent.** It starts, tells its status, records its outputs and ends as it does with Claude: the hooks say when a reply ended, the reply carries the done marker, and the outputs go through the `verdikt` command. A flow never asks which agent plays, and the port has no unattended run any more. An agent that holds sessions, tells its status and reaches the command plays steps with nothing more than its adapter.

**A step that asks waits for the person.** The permission modes are those of the session a person holds, so in Ask, Accept edits or the agent's own settings a step may stop on a request. That is what Claude does, and a step that must run alone takes Auto or Full access.

**A step does not start where it could not end.** Two things keep an agent from ever saying that a step is done, and each is refused before the program starts, with what to do: hooks that could not be set up, and a folder the agent asks to trust first. Codex and Grok ask that question before any hook runs, so the step would wait without a word. Verdikt reads the answer the user already gave, in the settings of Codex and with `grok inspect --json`, for the folder and for the main folder of its worktree, and never gives it for them. When the agent cannot tell, the step starts. A session a person opens still starts in both cases, since they are there to answer.

**The command is named `verdikt` in the instruction of a step.** The sandbox of Codex keeps `"$VERDIKT_COMMAND"` from the port of the host, while `verdikt` finds the mailbox of [ADR-0315](0315-an-agent-is-told-that-the-command-exists-and-looks-up-the-rest.md). With a mailbox, `output` and `flow answer` go through it like any other command. A skill may still say `"$VERDIKT_COMMAND" output`, so the instruction says to write `verdikt output` there too. Grok gets a rule that allows `Bash(verdikt *)` in a step, as Claude does: a line that chains another program still asks.

**The folder of `verdikt` leads the `PATH` of every session.** Claude Code finds it in the `bin/` of the plugin and Codex got it with its mailbox, but a Grok session, a person's too, was told of a command its shell did not find. The host now puts that folder there for whichever agent it starts.

**The instruction is said again in the prompt when a conversation goes on.** Codex and Grok keep the instructions their conversation started with, on a resume and on a fork, and ignore new ones without a word: a step that went on recorded nothing and never ended. Its prompt then starts with the instruction of the step.

**The skill of a step is the file the run kept.** An agent that loads no folder of skills is told, in its prompt, to read the `SKILL.md` of the run ([ADR-0252](0252-a-flow-run-keeps-the-skills-it-was-launched-with.md)).

**A locked task folder is kept with what each agent has.** Codex gets the permission profile of [ADR-0327](0327-codex-holds-a-session-with-hooks-approved-for-that-start.md), and can write elsewhere in the worktree. Grok has no sandbox that closes one folder alone, so its step reads only. A conversation of Grok keeps its sandbox, so a step that goes on across that line is refused.

**The mailbox of Codex is a writable root of its settings, not `--add-dir`.** `codex resume` refuses `--add-dir`, so a session in Auto or Accept edits could not be opened again.

This replaces, in [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md), how a Codex session runs, its closing message and where its skill is found, but not `agent:` and its checks. It replaces the unattended run and what its hooks tell in [ADR-0329](0329-a-step-hands-its-servers-and-its-conversation-to-every-agent.md), the step, its closing message and the untrusted folder in [ADR-0328](0328-grok-holds-a-session-with-hooks-in-a-plugin-given-to-that-start.md), and what ADR-0327, [ADR-0331](0331-who-starts-a-job-names-its-agent-and-claude-stays-the-default.md) and [ADR-0335](0335-a-coding-agent-is-a-module-behind-one-port.md) say of an agent that runs once. It amends [ADR-0311](0311-a-command-reaches-the-host-through-the-door-of-who-runs-it.md), for which `output` and `flow answer` always go to `"$VERDIKT_COMMAND"`.

Set aside: keeping the one-shot run as a choice of the flow, which would be two behaviours to learn and to test for one step; trusting the folder for the user, which would let a repository run its hooks unseen; the lasting settings of Codex or Grok for the rule and the mailbox, which would change the program in the user's own terminal.

## Consequences

- A flow that ran with nobody there may now wait for an answer, when its steps have neither Auto nor Full access.
- The first Codex step in a repository the user never opened with Codex fails until they answer its question once.
- A step of Codex or Grok can be opened again and talked to, and a person can finish a merge it left in its own session.
- An agent that tells no status cannot play a step. None is in that case today.
