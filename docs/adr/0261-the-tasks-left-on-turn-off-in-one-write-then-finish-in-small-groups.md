---
status: accepted
---

# 0261 — The tasks left on turn off in one write, then finish in small groups

[ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md) turns off, before the page can read them, every task left on when Verdikt starts, each by a turn of its own and all at the same time. Each turn asks about a dozen queries, SQLite has one connection, and the host serves nothing until they are all done, so the window waits longer the more tasks were left on. This ADR replaces, in "When Verdikt starts, every task left on is turned off", how those turns are made. What the user reads does not change: every task reads Off from the first screen.

**The state is kept first, a hundred tasks in one write.** `StartupTurnOffService` calls `TaskService.turnOffLeftOn` before the host is ready: one write for my own tasks, one for the picked-up ones. A hundred that cannot be written are turned off one by one, and the one that fails is logged. It turns no session off, since `SessionService` turned every session off in one write of its own.

**Then each task is finished behind the start, ten at a time.** `TaskService.finishTurnOff` publishes the `TaskStateChangedEvent` of the task, which runs its `teardown`. The next ten wait until each `teardown` of these runs or is over, not until it ends, and the host serves the page in between.

**A task the user reaches first is finished first.** Any turn of the task, an archive or a pick-up publishes the event that still waits before it does its own work, so a `launch` still comes after the `teardown`, and nothing turns off a task the user has just turned on.

Consequences: `TaskSavedEvent` and `TaskActivityChangedEvent` name every task of a write, so the board and the sync are told once. When Verdikt quits before every task is finished, the `teardown` of the others does not run at the next start, as for one cut by quitting (ADR-0193).

Rejected: turning the tasks off behind the start by whole turns, which shows them On for a while and can stop what the user has just started in one; and waiting for each group's `teardown` to end, which holds the others for up to two minutes behind a slow script.
