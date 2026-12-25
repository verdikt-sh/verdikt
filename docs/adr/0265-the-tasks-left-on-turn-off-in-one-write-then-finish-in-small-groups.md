---
status: accepted
---

# 0265 — The tasks left on turn off in one write, then finish in small groups

[ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md) turns off, before the page can read them, every task left on when Verdikt starts, each by a turn of its own and all at the same time. Each turn asks about a dozen queries, SQLite has one connection, and the host serves nothing until they are all done, so the window waits longer the more tasks were left on. This ADR replaces, in "When Verdikt starts, every task left on is turned off", how those turns are made. What the user reads does not change: every task reads Off from the first screen.

**The state is kept first, a hundred tasks in one write.** `StartupTurnOffService` calls `TaskService.turnOffLeftOn` before the host is ready: one write for my own tasks, one for the picked-up ones. A hundred that cannot be written are turned off one by one, and the one that fails is logged. It turns no session off, since `SessionService` turned every session off in one write of its own.

**Then each task is finished behind the start, ten at a time.** `TaskService.finishTurnOff` publishes the `TaskStateChangedEvent` of the task, which runs its `teardown`. The next ten wait until each `teardown` of these runs or is over, not until it ends, and the host serves the page in between.

**A task the user reaches first is finished first.** Any turn of the task, an archive or a pick-up publishes the event that still waits before it does its own work, so a `launch` still comes after the `teardown`, and nothing turns off a task the user has just turned on.

Consequences: `TaskSavedEvent` and `TaskActivityChangedEvent` name every task of a write, so the board and the sync are told once.

**A quit loses no `teardown`.** When Verdikt quits before every task is finished, `TaskService.turnOnUnfinished` turns back on, before the processes are stopped, the tasks whose event still waits, one write for my own tasks and one for the picked-up ones. The next start finds them left on, turns them off and runs their `teardown`, once. A task the user reached in between has published its event, so it keeps the state the user gave it. The quit then gives the ten under way half a second to start their `teardown`.

**A crash can lose some.** When the host dies without closing (a `kill -9`, a power cut) before every task is finished, nothing turns these tasks back on: they read Off, and their `teardown` waits for the user to turn them on and off again. Covering it takes a mark kept in the database for each task, for a window of a few seconds after a start.

Rejected: turning the tasks off behind the start by whole turns, which shows them On for a while and can stop what the user has just started in one; and waiting for each group's `teardown` to end, which holds the others for up to two minutes behind a slow script.
