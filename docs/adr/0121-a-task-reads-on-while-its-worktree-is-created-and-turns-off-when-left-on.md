---
status: accepted
---

# 0121 — A task reads on while its worktree is created, and turns off when left on

[ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md) replaces what a task left on offers: it turns off when Verdikt starts, so no menu offers "Turn on" and "Turn off" at once. A task whose worktree is being created still reads On.

[ADR-0114](0114-a-task-reads-what-it-runs-not-its-flag.md) pairs the state of a task with a reading of what it runs, and calls a task that is on but reads `stopped` Off, with "Turn on". That left two holes. A task the user just created reads `stopped` while `git worktree add` runs, since nothing runs yet and its `launch` has not passed, so its sidebar row was named "<title>, off" until its `launch` started. And a task left on across a relaunch offers only "Turn on", so nothing in the page could turn it off and run its `teardown`, which runs only on a turn off. This ADR replaces the sentence of ADR-0114 that says a task that is on reads Off with "Turn on" when it is `stopped`; the rest of ADR-0114 stands.

**A task whose worktree is being created reads On, whatever the reading says.** Its worktree's status is already `creating`, which the task view shows as "Creating the worktree…"; the page reads that status before the reading, so the row of a task being created is named by its title alone, as a task that is on. A task that is off still reads Off while its worktree is created. The host is left as it is: the reading is the script module's, and the worktree's status is the task's, both already on the page.

**A task left on offers "Turn off" next to "Turn on" in its menus.** A task is left on when its state is on and it reads Off: it still reads Off, and "Turn on" still asks for `launch` again (`TaskRelaunchAskedEvent`). The row menu and ⌘K add a "Turn off" action (`turn-off`) only for such a task; it turns the state off as any turn off does, so `ScriptTurnService` stops what the task's worktree owns, which is nothing, then runs `teardown`. The action is never greyed out by a missing agent, since turning off starts none. The task view keeps its one switch, Off with "Turn on", so the view and the sidebar keep reading the same.

Rejected: a third reading, such as "Starting", for a task being created, which would add a label the switch never shows, since the task view shows the switch only once the worktree is ready; offering only "Turn off" for a task left on, which would hide the relaunch ADR-0114 gives it; and running `teardown` from the page without a turn, which ADR-0049 refuses for a task that is on.
