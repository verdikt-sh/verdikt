---
status: accepted
---

# 0242 — The host starts the session of a flow step and keeps it without a page

A flow is meant to run while the user does something else, yet it needed a window. The page started the session of each step ([ADR-0175](0175-each-flow-step-starts-a-new-session-with-a-fresh-conversation.md)), so with no window open the run stopped at its next step. And a terminal lived only 10 seconds without its page ([ADR-0013](0013-a-terminal-outlives-its-page-for-a-grace-period.md)), or none at all once its window closed, so closing the window ended the claude of the running step, which now fails that step ([ADR-0240](0240-a-flow-step-that-cannot-go-on-fails-and-an-ended-run-never-moves.md)).

This replaces, in ADR-0175, "the page reports a step session that never started as waiting for its step start, so the page starts it even when it shows another session", and, in [ADR-0210](0210-a-flow-step-starts-a-new-session-reuses-the-one-before-or-forks-it.md), the refusal to start a step's session while a claude of another one runs its conversation. It narrows ADR-0013's grace period to the terminals that serve no running step.

It also changes two rules of [ADR-0052](0052-a-session-is-a-host-row-started-through-the-terminal-door.md). "`claude` starts through `terminal.open { sessionId }`" now holds for the page only: the host starts the claude of a step itself, through `TerminalService.startUnwatched`. And ADR-0052 set aside "a second way to open one", a terminal the page does not ask for: this is one, taken because a run must go on with no page, and kept from becoming two paths by sharing the start of `terminal.open` past the port. The rest of the four stays accepted.

**The host starts every step's session, the first one included.** On each change of a flow run, the terminal module looks whether the session of a running step still waits for its first start. It waits for the task's worktree and for its launch, then opens a detached terminal, on a PTY with no terminal port, whose screen is kept as for any detached terminal. A run stopped meanwhile starts nothing, and a session or a task turned off meanwhile fails the step as ADR-0240 says for a session that ran. A launch that fails keeps the step waiting, since the user can run the launch again. So does an MCP server that runs something the user has not approved ([ADR-0235](0235-the-files-a-local-mcp-server-runs-are-trusted-like-scripts.md)): the session asks to approve it, then starts.

**A page takes over the terminal it finds.** Opening a session whose claude runs in a detached terminal gives that terminal to the page, under the id the page made and at its size, instead of refusing with `SESSION.ALREADY_RUNNING`. The page therefore opens a session the same way whether or not the host started it, and one claude runs when both start it at once.

**The terminal of a running step waits for no page.** Neither its closed port, nor its grace period, nor the page being gone closes it. When the step ends with no page there, the grace period starts then. The terminals of plain sessions and shells close as before, and quitting Verdikt still ends every program, without failing a step.

**A page that reloads during a start gets that claude.** A port that closes before its claude has started detaches the terminal, so the page that comes back takes it over.

**A session that cannot start fails its step.** The step fails with a reason the user reads next to it: no worktree, a model no longer offered, an agent not installed, a skill with no file, too many terminals open, another claude left open on its conversation, or a claude that did not start.

**A step waits its turn on its conversation.** A step whose conversation another session's claude runs waits as long as that claude works or waits for an answer. Once it is idle, or closing, the step waits 30 seconds more, then fails and asks the user to turn that session off, since an idle claude would hold the run for ever. A start the page asks for is still refused with `SESSION.ALREADY_RUNNING`, and waits only while the other claude closes. Turning its session off, closing its terminal or quitting ends the wait.

Consequences: a step that waits for the user keeps an idle claude, and one of the 64 terminals, for as long as it waits. A claude nobody has looked at yet draws its screen at 80 by 24, and draws it again at the size of the page that opens it.

Set aside: a hidden window that starts the steps, which keeps a renderer alive only to pass on a call; a longer grace period, which moves the moment a step is killed without removing it; polling the runs for a step to start, where each change of a run is already published.
