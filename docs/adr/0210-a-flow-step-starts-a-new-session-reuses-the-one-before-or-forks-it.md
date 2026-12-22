---
status: accepted
---

# 0210 — A flow step starts a new session, reuses the conversation before it, or forks it

[ADR-0175](0175-each-flow-step-starts-a-new-session-with-a-fresh-conversation.md) started every flow step in a new session with a fresh conversation, so a step never inherits what the earlier steps said. Some flows want the opposite: a fix step that should read the review it answers, or several takes that each start from the same plan. A skill step may now say `session: new`, `reuse` or `fork`; `new`, the default, is what ADR-0175 decided, so a flow that does not say it runs as before.

This changes one decision of ADR-0175, the rest staying accepted: "Its first start is a first start, `claude --session-id <new id> …`, never `--resume`" now holds for a `new` step only. Every step still starts a new session of the task, the session of the step before still turns off, and each step still has its own flow step run.

**The step before is the play before it in the run.** A step that reuses or forks goes on from the session of the step run whose `seq` comes right before its own, which, with `next:` routing (ADR-0208), is the step that ran before it, not the one above it in the file. A rerun keeps its `seq`, so it goes on from the same session.

**`reuse` goes on with the same conversation; `fork` goes on from a copy of it.** `StepStart` carries the conversation the step goes on from: `new`, or `reuse` or `fork` with the session of the step before. `SessionService` checks that session is one of the same task and puts its conversation back when Claude Code cleared it, as before any resume (ADR-0057), else refuses to create the step's session. A `reuse` session takes the conversation id of the session before, and its first start is `claude --resume <id> …`. A `fork` session has its own new conversation id, and its first start is `claude --resume <id before> --fork-session --session-id <own id> …`, which leaves the conversation before unchanged. Every later start of either resumes its own conversation id. The session keeps the conversation it went on from in a new column, `resumed_conversation_id`; reuse and fork are told apart by whether it equals the session's own conversation id.

**A conversation may belong to two sessions.** Since a `reuse` session shares the conversation of the session before, the `unique` constraint on `session.conversation_id` (migration `0012`) is dropped; sqlite cannot drop a constraint, so migrations `0061` to `0063` create the new table, copy every row into it, then replace the old one, as `0002` to `0004` did for `preference`. Nothing looked a session up by its conversation id; `SessionService.conversationsOf` may now name one conversation for two sessions, the same file, which the conversation upload, keyed by conversation id, records once.

**What has no conversation cannot be gone on from.** A step that reuses or forks is a flow problem, placed at its line, when it is the first step, or when a script step may run right before it through the order of the file or a `next:`. A `session:` on a script step is a flow problem too.

Consequences: a `reuse` step reads everything the steps it goes on from said, with their context and cache, and fills the same context; a `fork` step reads it all too, and what it adds stays in its own copy. The session of the step before is turned off when the step starts, and a session does not start while a claude of another session of its task with the same conversation still runs (`SESSION.ALREADY_RUNNING`), so one conversation is never run by two processes. A flow snapshot saved before this change reads its skill steps as `new`.

Set aside: resuming the conversation in the same session, which ADR-0175 set aside for a step and would merge two step runs into one session; a step that names the step it goes on from, which `next:` routing makes unclear and the issue does not ask for. The agent provider of a step is checked once a step may name its own (`reuse` and `fork` need the provider of the step before); today every step runs Claude Code, and the per-step agent of #382 brings that check.
