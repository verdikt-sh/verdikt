---
status: accepted
---

# 0114 — A task reads what it runs, not its flag

[ADR-0121](0121-a-task-reads-on-while-its-worktree-is-created-and-turns-off-when-left-on.md) replaces how a task that is on reads while its worktree is created. [ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md) has a task that is on read On when it is `stopped`, and turns a task left on off when Verdikt starts, which this ADR rejects below: `teardown` runs, and only the tasks this device runs are turned off.

The state of a task ([ADR-0049](0049-turning-a-task-off-or-on-is-an-event-the-script-module-applies.md)) is the user's intention, kept in a synced column. Nothing compared it with what runs: quitting the app stops every process `launch` left, yet a task left on still said "On" after a relaunch. This ADR replaces the part of ADR-0049 that says `TurnTaskCommand` publishes an event only when the state changed; the rest of ADR-0049 stands.

**The flag stays the intention; the task view shows a reading of what runs.** `ScriptRunningService` in the script module reads a task as `running` while a process its worktree owns is live (what `launch` left, `launch` itself, or the task's shell), `ready` when nothing runs and its `launch` passed, or found no script, since the app opened, and `stopped` otherwise. The page pairs it with the flag: a task that is off reads Off; a task that is on reads On when it runs or when one of its sessions is on, Ready when it is `ready`, and Off with "Turn on" when it is `stopped`, which is the case of every task left on across a relaunch. "Since the app opened" is the time `ScriptRunningService` was built, compared with the last write of the task's `launch` run, so nothing is written at start and the synced column is never reset.

**Turning on a task that is already on asks for `launch` again.** `TurnTaskCommand` keeps the flag as it is and publishes `TaskRelaunchAskedEvent`; `ScriptTurnService` runs `launch` as for a turn on, only when the task reads `stopped`. Waking a session goes through the same turn, so it runs `launch` first on a task left on across a relaunch. Resetting the flag at start, as sessions are, was rejected: the column is synced, so a start on one Mac would turn the task off for every device, and it would have to skip `teardown`, a second kind of turn off.

**The page follows the reading through `task.watchRunning`, with no timer of its own.** The reading changes when the process module's records change, which its existing scan reports while records exist, and when a script run ends; `ScriptRunningService.changes` waits on those two signals and sends only the tasks whose reading changed, after one full first batch. With no process and no run, it waits and does nothing.
