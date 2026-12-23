---
status: accepted
---

# 0144 — A picked-up task shows the member task and can be put down

[ADR-0248](0248-a-session-on-a-member-task-picks-it-up-as-it-launches.md) renames "Put down" on the row "Remove from sidebar", and shows the activity of the member task on its page.

[ADR-0133](0133-a-picked-up-task-keeps-its-id-and-locks-its-documents.md) kept a picked-up task under the member task's id, but its page read the documents of my worktree while the Board page of the same id read the member task's. One id showed two tasks: my own `task.md` prompt file next to the member's documents, the member's documents missing when the worktree's folder took a suffix, threads keyed by a path the owner never had, and a tab opened on one page showing "not in this task" on the other. Nor could a picked-up task leave my sidebar. This ADR replaces three points of ADR-0133 and keeps the rest.

**A picked-up task shows the member task.** Its page lists the documents and open comment counts of the **Member task** the Board mirrors (`team.memberTask`), as the Board page does, and its reader is the member reader, which never writes: no file to add, no drop, no edit, only comments. Only its sessions are mine. So both pages of one id show one task with the same documents and the same threads, and an open file tab, kept per task id, means the same document on both; a tab whose path is not among the task's documents is dropped rather than shown as missing. This replaces ADR-0133's page of a picked-up task, which listed the documents of my worktree.

**The locked copies go into the member task's own folder.** The **Picked-up task** keeps the member task's task folder (`picked_up_task.task_folder`, migration 0040), read from the paths of its documents, and its **Locked copies** are written into `.verdikt/tasks/<task folder>/` of my worktree, whatever name the worktree took; `TaskService.lockedFolderOf`, which locks its sessions, gives that same folder. A row picked up before this change has no task folder: its copies stay in the worktree's own folder until `LockedCopiesService` next follows the Board, which records the task folder from the member task's documents and writes the copies there. This replaces ADR-0133's "where `<slug>` is the worktree's folder name".

**A picked-up task can be put down.** `PutDownMemberTaskCommand` (`team.putDown`), offered as "Put down" on the row of a picked-up task, turns off every session of the task and marks its row put down (`picked_up_task.put_down_at`), keeping its worktree, its sessions and its copies; the task leaves the task list, its sessions with it, and `LockedCopiesService` no longer writes its copies. A task not picked up, or already put down, is refused with `TEAM.NOT_PICKED_UP`. Picking the member task up again from the Board finds that row: it clears the mark, takes the member task's title, member name and task folder as they are now, writes the copies again, and gives back the same task with its worktree and sessions, never a second worktree. "Turn off" on the row turns off every session of the task; a picked-up task has no state of its own to turn on. This replaces ADR-0133's "Putting a picked-up task down is left for later".

**The row names the member.** The row of a picked-up task in the sidebar and the header of its page show the initial of the member who made it ("Created by <member name>"), from `pickedUp.memberName`.

The three locks on the member's documents stay as ADR-0128 and ADR-0133 have them: the server refuses a `document.save` on another member's task (`SYNC.NOT_OWNER`), a session cannot write into the locked folder, and the page now offers no edit.

Set aside: deleting the copies a row of 0.2.0 wrote in the worktree's own folder before it moved them, which are mine and harmless; restarting a session started before its task folder was known so it takes the new lock, which waits for its next start; a put-down task offered under the Board's card in a list of its own, which nothing asks for yet.
