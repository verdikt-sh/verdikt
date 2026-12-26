---
status: accepted
---

# 0241 — Stopping a flow run turns off what it ran, and archiving its task stops it

[ADR-0284](0284-archiving-a-task-interrupts-its-unfinished-runs-and-a-restore-brings-them-back.md) replaces the section on archiving a task: its unfinished runs are interrupted, not stopped, and come back with it.

A stopped flow run read canceled while its work went on: the claude of a step, the agents of its workflow or a `codex exec` kept running and spending tokens, and a lane worktree could be removed under a session or a script still writing in it. Archiving a task left its flow run unfinished for ever, and a child run stopped on its own showed as a failure of its parent.

**Stop turns off the sessions of the steps it cancels.** This replaces, in [ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md), a step's session that stays open. Every step not yet over is canceled, those of all lanes included, and the session each one plays is turned off, whether it works or waits. Turning a session off ends its program with everything it started, a workflow's agents and `codex exec` included, and keeps its conversation, so the user can turn it on again and read it. A step that was already over keeps its session as it is.

**The run reads canceled first, and its lane worktrees go last.** The run is saved and announced before anything is ended, and Stop answers then, so the click shows at once and the end of a session finds a run that is over, which fails no step ([ADR-0240](0240-a-flow-step-that-cannot-go-on-fails-and-an-ended-run-never-moves.md)). The lane worktrees are removed only once the sessions and the scripts of the run are gone, the `launch` of a lane first, since a session waits for it to start and would hold its own end back. Only the lanes the run had when it stopped are removed, so a Restart made meanwhile keeps its own. The script module hands the flow module how to stop the scripts of a run (`FlowService.stopsScriptsWith`), since an event cannot be waited for. When a session or a script could not be ended, or its processes could not be confirmed gone, the lane worktrees of the run stay, and the archive of the task removes them.

**Stopping a child run stops its parent.** [ADR-0228](0228-a-sub-flow-is-frozen-with-its-parent-and-runs-as-a-child-run.md) stopped the child with its parent; the reverse now holds, and a start-up finishes either one the app quit in the middle of. The parent is canceled, not failed: the user ended the work, and a parent waiting on a Retry would ask about a choice already made. A child canceled by a refused approval cancels its parent the same way, as a refusal in the parent itself does.

**Archiving a task stops its unfinished runs first.** The question asked before an archive names the flows that are not finished, and says that a flow would be stopped while it does not know. The runs are stopped before the sessions of the task are turned off, so no step reads as failed. The archive waits for what they ran to end, but not for long: a run that could not be stopped, or that is slow to clear, is logged, and the task is archived all the same.

**None of this notifies the user**, who asked for it: a canceled run announces neither a failed step nor its end.

Set aside: refusing to archive while a flow runs, which adds a step for the same result; waiting for the sessions to end before the run reads canceled, which would make Stop feel slow; pausing the parent of a stopped child.
