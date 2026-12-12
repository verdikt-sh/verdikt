---
status: superseded by ADR-0193
---

# 0123 — A task on across a relaunch reads Paused, with Resume

[ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md) replaces it: a task left on turns off when Verdikt starts, and no task reads Paused.

[ADR-0114](0114-a-task-reads-what-it-runs-not-its-flag.md) pairs the state of a task with a reading of what it runs, and [ADR-0121](0121-a-task-reads-on-while-its-worktree-is-created-and-turns-off-when-left-on.md) calls a task that is on but reads `stopped` Off, with "Turn on" and "Turn off" in its menus. After a relaunch every task the user had on read Off, the same word as a task the user turned off, so the sidebar could not tell "I turned it off" from "the app was quit while it ran". This ADR replaces how ADR-0121 names such a task and its first action; the rest of ADR-0114 and ADR-0121 stands.

**A task whose state is on and that reads `stopped` reads Paused.** Its sidebar row is named "<title>, paused" and carries a "paused" mark where a task that is off carries "off", dimmed the same way; the task view reads Paused next to a "Resume" button, with "Run launch again, then resume" as its hint. A task whose state is off, or whose worktree is missing, still reads Off with "Turn on"; a task whose worktree is being created still reads On (ADR-0121). The flag and the reading are unchanged: Paused is only a third name the page gives to a pair it already had.

**Resume is the Turn on of a paused task.** The row menu, ⌘K and the task view offer "Resume" where they offered "Turn on", with the same action id (`turn`), the same "Turning on…" notice and the same effect: `TurnTaskCommand` keeps the flag and publishes `TaskRelaunchAskedEvent`, so `launch` runs again. It is greyed out by a missing agent as "Turn on" is. The row menu and ⌘K keep "Turn off" (`turn-off`) next to it, which turns the state off and runs `teardown` (ADR-0121); the task view keeps its one switch.

**The sessions of a paused task keep their own state.** Sessions are turned off at start, so under a paused task they read "<title>, off" and offer "Resume", as any session that is off; their rows are dimmed as under a task that is off, since nothing of the task runs.

Rejected: keeping Off for both, which is what this ADR fixes; resetting the flag at start, which ADR-0114 refuses for a synced column; a pause glyph of its own for the mark, which would add an icon the app has nowhere else while the "off" mark already has a look of its own; and a distinct action id for Resume, which would split one turn in two for the host and the menus.
