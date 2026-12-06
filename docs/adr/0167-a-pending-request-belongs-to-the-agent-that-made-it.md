---
status: accepted
---

# 0167 — A pending request belongs to the agent that made it

[ADR-0054](0054-the-host-holds-each-session-status-and-the-viewed-session.md) clears a session's pending requests when the next tool starts, and a question replaces them. With subagents, which run tools in parallel or in the background while the main agent or another subagent waits on the user, that rule turned a session waiting for an answer back to Working and dropped the question from its pending requests. This amends the first section of ADR-0054, "One pure rule turns a status and an event into the next status", and the hook list of [ADR-0053](0053-claude-code-reports-to-a-loopback-hook-receiver-opened-at-the-first-start.md), "Every start passes the hooks in the single `--settings` JSON"; their other sections stand.

**Each pending request and each tool in flight names its agent.** Claude Code's hook input carries `agent_id` when the hook fires inside a subagent, and none for the main agent. `SessionHooksService` reads it into the hook facts, and `SessionStatusDomainService` keeps it on every pending request and every tool in flight, the main agent's as none.

**A tool that starts clears only the requests of its own agent.** The next tool of an agent means that agent no longer waits; it says nothing of the others. A question adds to the pending requests, as a permission request already did. A tool that ends clears the request paired with it, and the unpaired requests of its own agent only. A permission request is paired with the last tool of the same agent, name and input. A session needs input for as long as one pending request is left, whichever agent made it, and works again once none is.

**`SubagentStop` clears the requests of the subagent that stopped.** A permission the user refuses runs no hook after its `PreToolUse`, so the main agent's next tool no longer clears it. Every start now passes an eleventh hook, `SubagentStop`, whose `agent_id` names the subagent that ended: its requests go, and a session left with none works again. It is not a report that follows a `Stop` for the finished reply of [ADR-0157](0157-a-finished-reply-is-told-once-its-session-stays-quiet-after-stop.md), since Claude Code also sends it for its own small agents, such as the prompt suggestion that runs once a reply ends.

**What a prompt, the end of a reply and an interruption clear does not change.** They still clear the requests of every agent, as ADR-0054 says.

**Notifications do not change.** `SessionInputNeededEvent` is still published when a session enters needs input, never again for a request that adds to those already pending.

Set aside: telling subagents apart by `agent_type` or by `tool_use_id`, which name a kind of agent or a tool, not the agent that runs it; keeping questions out of the rule of the next tool alone, which would still let one subagent clear another's permission request.
