---
status: accepted
---

# 0145 — A picked-up task follows the state of its member task

[ADR-0256](0256-a-session-on-a-member-task-picks-it-up-as-it-launches.md) replaces the "New session" button with "New standalone session"; which tasks take one stays.

[ADR-0144](0144-a-picked-up-task-shows-the-member-task-and-can-be-put-down.md) made a picked-up task show the member task, but not its state. When the member turned their task off, archived it or deleted it, the picked-up task stayed on and went on starting sessions on a task its owner had ended, and nothing on its row or page said so. This ADR adds that state and keeps the rest of ADR-0144.

**The member task's state is shared.** A pull keeps the `state` the server holds for a **Member task**, `on` or `off` (`member_task.state`, migration 0041), and applies a row again when only its state changed. Migration 0042 resets the cursor of every organisation so the next pull brings the state of the member tasks already on this Mac.

**A picked-up task keeps the state of the task it comes from.** `PickedUpStateService` follows the **Board** and gives each picked-up task the state of its member task through `TaskService.followMemberTask`, kept in `picked_up_task.member_task_state`: `on` or `off` as the member set it, `archived` when the member task is archived, whether the Board still mirrors it or has moved it outside the **Sync window**, and `gone` when the member task is no longer on this Mac. A member task restored by its member gives the picked-up task its state back. Picking the member task up again takes its state as it is now.

Each new state publishes `PickedUpTaskChangedEvent`, which the sync status counts as a pull, so the page reads the task list again: the state is followed after the pull that brought it, too late for the reread that pull triggered.

**An archived or gone member task ends the picked-up task.** When the state becomes `archived` or `gone`, every session of the picked-up task turns off, the task reads `off` and no session of it can start: `SessionService` refuses to create a session of it, to turn one of its sessions back on and to start one with `SessionMemberTaskGoneException` (`SESSION.MEMBER_TASK_GONE`), as it refuses a put-down task with `SESSION.TASK_PUT_DOWN`, before it writes anything, so a refused session leaves no row. The task module hands `SessionService` the rule once, at boot, through `SessionService.lockWith`, since the session module imports nothing of the task module. Its sessions, worktree and **Locked copies** stay, so its sessions stay readable. Its row in the sidebar reads "archived" or "removed" instead of "off" and offers no new session, and its page says who archived or removed it in place of the "New session" button. The page asks one rule, `takesNewSessions`, everywhere it offers to start a session: the sidebar, the task page, the command menu, the new session page, which sends back to the task, and the bar of an old session, which says who archived or removed the task and offers no Resume. A member task only turned `off` ends nothing: the picked-up task stays on, since the member may turn theirs back on, and the state is kept so a later change can show it.

The state goes from the team module to the task module through `TaskService`, as the title and the task folder do (ADR-0144): the task module keeps importing nothing of the team module, and listing tasks or starting a session reads a column of the host's database, never the server.

Set aside: showing on a picked-up task that its member turned theirs off, which the state already carries; deleting the worktree of an ended picked-up task, which stays until the user puts the task down.
