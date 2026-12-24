---
status: accepted
---

# 0184 — A picked-up task turns on and off with a state kept on this device

[ADR-0256](0256-a-session-on-a-member-task-picks-it-up-as-it-launches.md) renames "Put down" in the row menu "Remove from sidebar".

[ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md) replaces how a picked-up task left on reads: it turns off when Verdikt starts, reads On, Ready or Off, and its menus offer Turn on or Turn off, never Resume.

[ADR-0144](0144-a-picked-up-task-shows-the-member-task-and-can-be-put-down.md) let "Turn off" on the row of a picked-up task turn off its sessions only, since "a picked-up task has no state of its own to turn on". Its processes went on running, `teardown` never ran, the page read "Off" with no "Turn on", and the only way back was a new session. A picked-up task is work I do on my own Mac, in my own worktree, with my own `launch` and `teardown`: it should turn on and off as a task of mine does. This ADR replaces that sentence of ADR-0144, amends [ADR-0133](0133-a-picked-up-task-keeps-its-id-and-locks-its-documents.md) where it says a session that turns on leaves a picked-up task as it is, since it "has no state of its own to write", and amends [ADR-0145](0145-a-picked-up-task-follows-the-state-of-its-member-task.md) where a member task restored by its member gives the picked-up task its state back; the rest of all three stays.

**A picked-up task has a state of its own, kept on this device.** `picked_up_task.state`, `on` or `off` (migration 0051, `on` for the rows already there, then migration 0052 `off` for those already put down or ended, so a member task restored later still reads Off; a value it does not know read `on`), is mine: it never reaches the server, never changes `member_task_state`, and does not follow it. A picked-up task is picked up on. `PickedUpTaskAggregate.state` is the one place that reads it, `off` while the task is put down or ended whatever it stored, and `storedState` is what is saved, as `TaskAggregate.state` and `storedState` are for a task of mine.

**It turns through the same path as a task of mine.** `TurnTaskCommand` on a picked-up task has `StoredTaskListService.applyTurn` write its state through `TaskPickUpService.turn`, in the same per-task queue, then turn its sessions off for a turn off and publish `TaskStateChangedEvent`. The script module, which knows nothing of picking up, stops every process of the worktree and runs `teardown`, or runs `launch`, as for a task of mine. A turn that changes nothing publishes `TaskRelaunchAskedEvent` for a turn on, so `launch` runs again when nothing runs since the app opened (ADR-0114). A put-down or ended picked-up task cannot be turned and asks no relaunch.

**Its state is read where a task's state is read.** `TaskService.stateOf`, which the script module asks before it runs a script, reads the state of a picked-up task, `off` once it is put down or ended (ADR-0145). The running readings follow `TaskService.turnedOnIds`, the tasks of mine that are on and the picked-up tasks that are on, neither put down nor ended; the Board and the export keep reading `TaskService.summaries`, which holds only the tasks of mine. `ListTasksQuery` gives a picked-up task its own state, `off` once ended.

**The page and the row menu offer what a task of mine offers.** The page of a picked-up task reads On, Ready, Paused or Off by the rules of a task of mine, offers Turn off, Turn on and Resume, greys Turn on out with its reason when agents cannot start. Its row menu offers Turn on or Turn off, and Resume with Turn off once its launch stopped, then "Mark comments as read" and "Put down". An ended picked-up task reads "archived" or "removed" and offers no turn.

**What happens to a picked-up task turns its state as it turns a task of mine.** Each path saves the state first, then publishes `TaskStateChangedEvent` when the state changed, so the script module stops the processes and runs `teardown`, or runs `launch`:

- **Put down** turns the task off, with `teardown` when it was on, as archiving a task of mine does.
- **A later pick up** of a task I put down turns it on and runs `launch`. The first pick up is unchanged: it starts on, and `launch` runs once its worktree is ready (`WorktreeReadyEvent`).
- **A session that turns on** turns a picked-up task that reads Off back on, through `TaskListPort.turn` as for a task of mine, so its page says under the sessions that "A new session turns the task back on." A session of a put-down or ended picked-up task is turned off again, and nothing runs.
- **The end of the member task** (ADR-0145) turns the picked-up task off, with `teardown` when it was on. A member task restored by its member gives back its member task state, not mine: the picked-up task reads Off and offers Turn on. A member task only turned `off` leaves my state as it is.

Put down, a pick up and the end of the member task run in the same per-task queue as `applyTurn` (`TaskListPort.putDown`, `TaskListPort.pickUp`, `TaskListPort.followMemberTask`): a Put down that ran beside a Turn on could otherwise save over it, or publish `off` before its `on`, and leave `launch` running on a task put down.
