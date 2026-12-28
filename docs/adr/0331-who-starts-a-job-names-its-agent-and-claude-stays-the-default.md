---
status: accepted
---

# 0331 — Who starts a job names its agent, and Claude stays the default

[ADR-0335](0335-a-coding-agent-is-a-module-behind-one-port.md) put the agents behind one port and [ADR-0327](0327-codex-holds-a-session-with-hooks-approved-for-that-start.md) lets a person start a session with any of them, but some jobs still went to Claude with no way to say otherwise: the steps of an automation, the conflicts of a merge step, and writing a flow or a tool. Someone who has only Codex could not use them.

**Nothing changes for who names nobody.** A step without `agent:`, a merge step without `resolve: agent`, and an automation saved before this decision run with Claude, with the settings they had. This keeps the rule of ADR-0335 and ADR-0327, "a flow keeps its agent", for every start a person makes from New task.

**An automation may keep the agent that plays the steps naming none.** It holds the agent with its model, its effort, its permission mode and its fast mode, chosen with the menus of New task. The flow is read again at each start, then that agent is given to every skill step without `agent:` and to a merge step without one. A step that names its agent keeps it. The `model:` of a step without `agent:` is the name of a Claude model, so it gives way to the automation's. The snapshot of the run keeps the agent, so that running it again gives the same steps the same agent.

**The flow is checked with that agent before anything is created.** A step the agent cannot play, such as one with an MCP server or a workflow, pauses the automation with the reason, as a flow that no longer fits does. A device where the agent is missing holds the run and names it. No other agent is ever started in its place.

**The agent of an automation is one more optional column, on the device and on the server.** This adds to what goes up in [ADR-0293](0293-an-automation-has-a-private-copy-on-its-organisation-s-server-and-runs-on-one-computer.md). A write that names no agent leaves the one already there, on the server and on a device that pulls, because an older app or server sends none without meaning to remove it. So an automation goes back to Claude by naming Claude, never by naming nobody. An older app that takes an automation over runs it with Claude, since it knows nothing else.

**A merge step names the agent that resolves its conflicts, in `resolve:`.** `agent:` stands beside `model`, `effort` and `always`, with the names and the checks of a step. This replaces the last sentence on variants in [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md), "The agent that resolves a merge step's conflicts is the task's", and narrows the default model of [ADR-0226](0226-lanes-own-worktree.md): `sonnet` is for Claude, another agent takes its own default. An agent that runs once cannot be answered in its session, so what it leaves is finished by a person in the files.

**A flow or a tool is written by the agent the person chose, when it can.** The conversation checks its own file with the command ([ADR-0259](0259-a-flow-is-written-and-changed-in-flow-conversations-kept-out-of-the-tasks.md)), so its agent must run `verdikt` in a session. The port says so (`sessions.commandDoor`: how a session reaches the command, or nothing), apart from what an unattended run can do, since a program may close the network in one and not in the other. The agent chosen in New task writes when it is found and can; otherwise the first one found that can does. Each button names it, and a conversation keeps naming the agent it was opened with. A picker shows only when several can, and what is picked there is the choice of New task, so a person has one chosen agent and not two. When none can, nothing is offered but the empty file, and the core refuses such a conversation as well.

**A launch asks for the accounts of the agents its steps run.** The page of a flow and a run again tell which agents play their steps, sub-flows and merge steps included. New task names in its header, and asks for, the account of those agents only, so a flow played by an agent without accounts asks for none.

**A skill typed in a field is one of the agent that reads it.** A prompt field of a flow lists the skills of the automation's agent, or else of Claude when it plays a step, or else of the first agent of the flow, with that agent's sign ([ADR-0330](0330-an-agent-gives-its-skills-and-the-sign-that-calls-them.md)). An input of `type: skill` keeps the list Verdikt reads itself, whatever the agent, because the run freezes that skill from those folders ([ADR-0276](0276-a-flow-may-ask-which-skill-to-run.md)).

Set aside: an agent for a whole flow in its file, which would say the same as `agent:` on each step in a second place; one preference that would change who plays every flow, since the same flow would then play differently for two people; starting Claude when the chosen agent is missing.
