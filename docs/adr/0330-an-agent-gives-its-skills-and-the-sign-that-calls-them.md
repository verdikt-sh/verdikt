---
status: accepted
---

# 0330 — An agent gives its skills and the sign that calls them

The list of skills under a prompt read Claude Code's folder, whatever the agent of the session. Codex and Grok have skills too, found by rules of their own: Codex reads `.agents/skills` and its plugins, Grok merges the folders of three agents and leaves out those of a project it does not trust. Writing those rules again would follow each release of each agent, and be wrong in between.

**The port carries the skills of an agent.** `AgentSessions.skills` holds the **Skill sign** and the **Skill source**, or `null`, and an agent without one shows no list. A source is one of two kinds. `folders` names the folder of a repo and the personal one, and Verdikt reads the `SKILL.md` files itself: this is Claude Code, whose skills a flow also freezes from a commit (ADR-0252). `agent` answers the list itself for a folder: this is Codex, through `skills/list` of `codex app-server`, and Grok, through `grok inspect --json`. Neither takes a turn of a model, and both answer in 0.2 s.

**The list is the agent's, for the folder it would work in.** That is the worktree of a task, or the root of the repo for a new one. A project skill whose file is not in the commit the task starts from is left out, since its worktree would not have it. The reverse is not caught: a skill that is only on the branch to start from is not listed before the task exists. An agent that gives no answer refuses with `AGENT.SKILLS_UNREAD` rather than answer an empty list, so the page keeps the one it knew. The list also names the folders its skills come from, read from their files for an agent that answers itself, so the page shows the same for each agent.

**Codex is asked in the user's own home**, which amends ADR-0327: the personal skills and the plugins are there. Codex then fetches its plugin marketplace with git, and leaves an empty folder in `~/.codex/.tmp` when it is stopped first. The question runs with `GIT_ALLOW_PROTOCOL=file`, so git refuses at once, nothing goes on the network and nothing is left.

**The page writes the sign of the agent.** Codex calls a skill with `$name` and reads `/name` as text. The prompt offers the skills after `/`, the key people know, and after the sign, and inserts the call that works; the calls already typed follow when the agent changes. A prompt that reaches a session start with `/name` first, from the command line or an automation, takes the sign when the agent lists that skill for its folder, and is left as it is after 3 s without an answer.

**A flow counts its own steps.** The skill of a step is known before the agent says anything, and an agent that runs a step unattended says nothing. The session module publishes `SessionStepStartedEvent` once the program of a step runs, and the skill use module writes the skill of that step. The call the hooks of Claude Code report for the same prompt is then left out, so each step counts once (this amends ADR-0181).

**What an agent does not tell is not shown as a zero.** The prompt a person types in Codex or Grok comes with a hook report, and is matched against the list of the agent. Neither tells when its model picks a skill by itself, it only reads a file. Insights shows a dash there and says why.

Considered:

- Reading the folders of each agent in Verdikt: no program to start, but a copy of rules that change with each release, plugins included.
- Turning the plugins of Codex off for the question: nothing is fetched, and the skills of the plugins are missing.
- Counting a read of a `SKILL.md` as a call: an agent also reads one to edit it.
