---
status: accepted
---

# 0248 — A workflow step titles its session, and a bare command takes no short title

[ADR-0187](0187-a-flow-steps-session-is-titled-by-its-step.md) titled the session of every flow step by the first line of its pending prompt, `/<skill> …`. A workflow step's session read as the instruction written for the agent, and a task started with `/<flow>` alone was renamed by the few words a small model made of that name.

This replaces, in ADR-0187, "its title becomes the first line of its pending prompt" for the step below, and "`SessionTitleService` still asks Claude Code for the short title of its prompt" for a prompt that is only a command. The rest stays accepted.

**A workflow step titles its session.** It gives it `workflow <name>`. A skill step keeps the first line of its pending prompt, `/<skill> …`, with or without an `id:` of its own: New task and the page of the flow name it `/<skill>` before the run, and the graph, the sidebar and the next-step button keep that name during it. A rename by the user still changes the title.

**A prompt that is only a command asks for no short title.** `/<flow>` or `/<skill>` with no text after it holds nothing to sum up, so its session and its task keep it as their title.

Consequences: a session created before this keeps the title it was given.

Set aside: titling the session of a skill step by its `id:`, which gives one step two names, and hides the arguments that tell the steps of one skill apart.
