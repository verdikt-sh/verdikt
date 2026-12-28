---
status: accepted
---

# 0333 — One default agent plays what names none, and a model belongs to its agent

[ADR-0331](0331-who-starts-a-job-names-its-agent-and-claude-stays-the-default.md) let a job name its agent and kept Claude for every job that names none. Someone who has only Codex or only Grok still had to name it on each step, merge, variant and automation, and a flow written by a colleague asked them to install Claude.

**One agent of the device plays everything that names none.** The steps, the merges and the variants without `agent:`, the automation nobody gave an agent, the `verdikt` command without `--agent`, the writer of a problem report and the first New task all ask the same rule, `defaultAgentAmong` of `@repo/sdk`. It takes the agent chosen in Settings when it is installed, or else the first agent installed in the order of the catalogue, where Claude Code comes first. So one agent installed is enough, and nothing is asked. This replaces "Claude stays the default" of ADR-0331, and "A flow step without `agent:` stays on the agent of the task, which is Claude" of [ADR-0326](0326-a-coding-agent-is-a-module-behind-one-port.md).

**The choice is a preference, `defaultAgent`, apart from the agent of New task.** `agent` follows what the person last picked for a prompt, so using it would change who plays every flow each time a prompt went to another agent. Until a person chooses, `defaultAgent` holds nothing and the rule answers, so an agent installed or removed later needs no write. Claude Code keeps its model and its effort in the preferences of these names whichever agent is the default one, which replaces the last sentence of [ADR-0327](0327-codex-holds-a-session-with-hooks-approved-for-that-start.md) on them: nothing moves. Settings shows the choice only when several agents are installed.

**An agent that is named is never replaced.** A named agent that is missing is still asked for before the start, and an agent that cannot play a step still refuses it. The default agent only fills what was left empty. A `workflow:` step that names no agent is refused where the default agent runs no workflow, with the same words.

**The same flow may play with two agents on two devices.** ADR-0331 set this aside. It is accepted here, because the other answer is a flow that does not run at all for whoever lacks Claude, and who needs one agent can write it on the step.

**A model belongs to one agent, told by its name.** The description of each agent gives the prefixes its models start with (`modelPrefixes`). A step that names no agent and asks for a model of another one runs with the model kept for the agent that plays it, and New task and the form of an automation say so before the start, while the page of a flow shows the model each agent will use. A model chosen in New task for one agent never reaches another either. A name no agent owns is kept as written, since it may be a model that came out after this version. A step that names its agent and its model is taken at its word. When the step names only its agent, the model of the flow is used if it is one of that agent. Set aside: reading the models of each agent at the launch, which starts a program and fails without a network; one name such as `best` mapped to each agent, which hides what runs.

**A run keeps the agent and the model it started with.** The launch writes both on every step of the snapshot, so a new default never reaches a run in progress, and running it again keeps its agent. A stored run that names none was started before agents had names, and reads as `AGENT_BEFORE_NAMES`.

**The levels of effort are one scale, and each model says which it has.** `low`, `medium`, `high`, `xhigh` and `max` gain `ultra` and `persistent`, which only some models have. A menu shows the levels of the model chosen, and Settings those of the models of the agent. A level the model lacks becomes the nearest one it has when the session starts, and the menu shows that one before the start. A stored level this version does not know reads as `high`, so an older app opens what a newer one wrote.

**An agent installed while the app runs is found when the window comes back.** On the `focus` event of the window, the page looks again for the agents that were missing, and asks those that were signed out again, and only those; opening Settings looks for all of them. Nothing is timed, as for the state of the server ([ADR-0034](0034-the-app-learns-the-server-s-state-when-it-calls-it-or-comes-to-the-front.md)).

The files of the skills a flow calls stay in the folder of Claude, whatever agent plays the step: Verdikt reads and freezes them itself ([ADR-0330](0330-an-agent-gives-its-skills-and-the-sign-that-calls-them.md)).
