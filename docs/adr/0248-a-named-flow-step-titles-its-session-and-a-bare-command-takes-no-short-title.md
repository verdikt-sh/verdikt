---
status: accepted
---

# 0248 — A named flow step titles its session, and a bare command takes no short title

[ADR-0187](0187-a-flow-steps-session-is-titled-by-its-step.md) titled the session of every flow step by the first line of its pending prompt, `/<skill> …`. Two steps that play the same skill then read alike in the sidebar though their flow names them apart, a workflow step's session read as the instruction written for the agent, and a task started with `/<flow>` alone was renamed by the few words a small model made of that name.

This replaces, in ADR-0187, "its title becomes the first line of its pending prompt" for the steps below, and "`SessionTitleService` still asks Claude Code for the short title of its prompt" for a prompt that is only a command. The rest stays accepted.

**A step the flow names titles its session.** A skill step with an `id:` of its own gives its session that id; a workflow step gives it `workflow <name>`. A skill step with no `id:`, whose id is its skill or its skill and a number, keeps the first line of its pending prompt, which says more than `plan-2`. The graph, the sidebar and the next-step button read a step by this one rule. A rename by the user still changes the title.

**A prompt that is only a command asks for no short title.** `/<flow>` or `/<skill>` with no text after it holds nothing to sum up, so its session and its task keep it as their title.

Consequences: a session created before this keeps the title it was given. An `id:` is now read by people, on the screens as in the references of the flow.

Set aside: titling every session by its step's id, which hides the arguments that tell the unnamed steps of one skill apart.
