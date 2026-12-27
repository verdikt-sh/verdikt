---
status: accepted
---

# 0294 — A run that succeeds archives its own task

An automation that runs every hour makes a task and a worktree every hour. Left alone, they fill the sidebar and the disk, and the runs that need the user are lost among those that do not. **A run that succeeds archives its task by itself**, through the same archive as the user's: the branch, the documents and the uncommitted files are kept, and Restore brings everything back. A **Run now** follows the same rule as a scheduled run. Nothing is announced, neither with a toast nor a notification, because the history and the Archived page both show it.

**A failed run stays until a later run of the same automation succeeds**, since the failure is then behind. "Later" is said of both its named time and its end, so an older run the user finishes afterwards does not hide a newer failure. A run that waits, and one the user canceled, is never touched.

**Every condition is read again right before the archive**, on the archive queue of the task: the automation still exists, every other run of the task is over, no session works or waits, and no window shows the page of the task. When one does not hold, the task stays and is looked at again on the next event about it, when the page is left, and when the app starts. The start also takes up what a stop cut between the success and the archive.

**The archive of nobody is stricter than the archive of the user.** An **Unattended archive** is refused while the worktree is being made, when its repo is gone, when its uncommitted files cannot be listed, or when its `teardown` would ask for an approval. The task then stays visible for the user to decide. Uncommitted files that can be listed are no reason to refuse: the archive keeps them and Restore puts them back (ADR-0255). Files git ignores go with the worktree, as with any archive.

The automation module declares what it needs, an `UnattendedArchiver`, and the archive module answers it when the app starts. A call from the automation module to the archive module would close a ring: a restore asks the sync for documents, and the sync sends automations.

**A task the user restored is never archived on its own again.** The occurrence keeps the date its task was first seen archived, and never loses it. That date says enough: an occurrence that has one is no longer a candidate, live or not. It is written by the archive itself, on `TaskSavedEvent` and `TaskRestoredEvent`, and at the start for what a stop hid.

**A task is not archived while a window shows it.** The page would otherwise change under the user, and a text being typed would go with it. A window says which task it shows by holding a subscription open, so a window that closes or crashes lets go of it by itself. A task counts as shown for a few seconds more, and so does every task when the app starts: a window that reloads or opens again has the time to say what it shows.

**The archived runs are listed under their automation**, one row each, unfolded by pages, and no longer among the archived tasks. The task module knows nothing of automations: it leaves out what an `ArchivedRunSource` claims, which the automation module registers, as `HolderSource` does (ADR-0230). A removed automation keeps its row while it has archived runs. A run opens read-only where it is (ADR-0291), and its breadcrumb leads back to the history or to the Archived page, whichever it was opened from. This changes one part of ADR-0089, that one procedure without input nor pages reads every archive: it still reads the others, while the runs of automations, which grow without end, have their own procedures, read by pages.

The trade-offs: the page of a task left open keeps its run live for as long as it stays open; the command menu, which searches the archived tasks, no longer finds an archived run, while the Archived page does; and a failure that no success follows stays until the user archives it.

Set aside: a date of restoration on the task, which the organisation's server would have to learn although only this device archives by itself; a delay before the archive, which only moves the same conditions; and archiving under the user with a move to the read-only page, which loses the text being typed.
