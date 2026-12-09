---
status: accepted
---

# 0186 — A flow step's session is titled by its step

[ADR-0160](0160-a-flow-step-resumes-the-same-conversation-in-a-new-process.md) titled the session of a flow's first step from the argument, and [ADR-0175](0175-each-flow-step-starts-a-new-session-with-a-fresh-conversation.md) titled the session of each later step from its prompt, `/<skill> …`, as any session. In the sidebar the first step's session then read as a copy of its task, the row above it, and did not say which step it played, while the later ones said their skill (#262). A later step's session could also lose its skill to the short title Haiku gave its prompt.

This replaces, in ADR-0160, "so its title and its short title come from the argument" in "The first step is a session's first start", and, in ADR-0175, "The new session is titled from its prompt as any session" in "A step start creates a new session". The rest of both stays accepted.

**A session made for a step is titled by its pending prompt.** When a session is prepared for a step, its title becomes the first line of its pending prompt, `/<skill> …`, as [ADR-0178](0178-a-flow-step-may-name-its-own-args.md) resolves it, whether the step is the first or a later one. The title stays once the first start consumes that prompt. Every step's session thus names its skill, and the task's sessions read as the flow's steps.

**A session made for a step never takes a short title.** For the first step's session, `SessionTitleService` still asks Claude Code for the short title of its prompt and still publishes `SessionTitledEvent` for its task, but the session keeps its step's title. A later step's session asks for none: its prompt is its pending prompt, which titles no task. A rename by the user still changes a step's session.

**The first step's session keeps the argument as its prompt.** Its prompt stays the text typed after the flow's token, or `/<flow>` when it is empty, and its pending prompt stays `/<skill> …`. The task, titled by that same text, still takes the short title of its prompt through `SessionTitledEvent`, so the task's title and how a restored task reads do not change.

Consequences: a session created before this keeps the title it was given. A flow asks Haiku for one short title, not one per step. A session renamed by the user keeps its new title. A step's session no longer reads as its task's title or as Haiku's words; its own title says only its skill and its text, which the task's title already summarises.

Set aside: replacing the first step's session's prompt with `/<skill> …`, which would make the task's short title come from it and never match a task titled by its argument; adding the step to the task row instead, which #202 asks for apart and which leaves the session rows unlike one another.
