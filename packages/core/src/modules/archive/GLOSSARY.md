# Archive

Archiving and restoring a task, and putting back the missing worktree of a task that is not archived. Archiving a task: the task leaves the sidebar at once and keeps its commits, on the branch its worktree is on or under a **Detached ref** when it is on none, while its worktree is cleaned up behind it. `ArchiveService` writes an archive run, has the task module mark the task archived and turn its sessions off, and answers; then `ArchiveRunService` has the flow module put the task's unfinished runs away (ADR-0284), waits for the task's `teardown` within its [Teardown bound](../script/GLOSSARY.md), keeps its documents in the app's data, has the worktree module keep its **Uncommitted copy**, put away the **Lane worktrees** of the unfinished runs and remove the others, then delete the worktree, and gives the task's port range back. A lane worktree git keeps fails the cleanup before the worktree is touched. A ready worktree whose repo cannot be read is left in place and fails the cleanup as `repo-missing`. Sessions that fail to turn off twice fail the archive as `sessions` before any cleanup: the worktree stays until a later start turns them off. Uncommitted files that cannot be kept fail it as `uncommitted`, before the removal: the worktree stays until a later start keeps them (ADR-0255). A cleanup interrupted by a stop resumes at the next start from the step its archive run reached, behind the start, which does not wait for it. Each archive run is one row of a table only the host has (ADR-0025, ADR-0090).

Restoring a task: `ArchiveService.restore` queues the restore behind the task's archive, and `RestoreService` writes a restore run, has the task module put the task back on top of the list, off, and answers with the session it will turn on; then `RestoreRunService` waits for the cleanup of the task's archive under way and replays four steps, each one safe to run twice: it has the worktree module recreate the worktree at its path on what it was on, its kept branch or a detached commit, and put its [Uncommitted copy](../worktree/GLOSSARY.md) back (ADR-0255), with the lane worktrees put away, has the sync module put back the documents the organisation's server holds and the disk does not (ADR-0102), then has the worktree module put its kept documents back where the server had none, has the flow module bring the unfinished runs back (ADR-0284), turns the task on and waits for its `launch` to pass or to be absent, and turns the session on, unless it plays a flow step and has no conversation to resume, since that would play the step again. A failed step writes its cause on the restore run and leaves the task restored; restoring the task again replays every step. A kept document that cannot be put back fails the documents step. An archive stops a restore under way, after putting back the kept documents still missing: it is refused while one cannot be written, and sets the kept copy aside when one cannot be read. A restore run lives while its restore runs, and stays while it is failed. Only the runner in memory says a restore runs: a run stored with no failure that no runner holds is failed as interrupted where it is read. A stop cuts a restore: at the next start, a restore stopped at the worktree or the documents fails as interrupted, one stopped later is forgotten, and nothing is replayed alone (ADR-0091).

A flow conversation is archived and restored as the task under it, with no worktree to clean up or put back. Once a flow is deleted, `DeletedFlowService` archives, on `FlowDeletedEvent`, the conversation that wrote it (ADR-0259).

Restoring a session: `ArchiveService.restoreSession` runs on the queue of the session's task, refuses while the task is archived, and has the session module clear the session's archived date; the session comes back under its task, off, and no step runs (ADR-0091).

Putting back a missing worktree: `ArchiveService.worktreePresence` reads whether a ready task's worktree folder is still on the disk, and, when it is not, the branch it was on, kept or gone, and the base a new branch would start from; nothing of it is stored. `ArchiveService.restoreWorktree` runs on the task's queue, writes a restore run of the kind the user picked, has the task module turn the task off, and replays the same four steps as the restore of an archived task: the worktree comes back on its kept branch, or on a new one started from the base, and `task.md` is written back, with the text its worktree keeps (ADR-0277) or else the task's first prompt, when neither the kept copy nor the server had one. The documents step counts the distinct paths it put back or found there. An archived task is refused, and a task whose folder is there starts nothing (ADR-0092).

Reading what is archived, without restoring it: `ArchivedTaskService` gives the facts of an archived task, the state of its files, and its sessions with whether their conversation can be read here, and `ArchivedDocumentService` lists and reads its documents from the task folder, else from the kept copy, else from the organisation's server. `ArchivedConversationService` gives what was said in a session, from this computer or else from its [Downloaded conversation](../conversation-download/GLOSSARY.md), without the [Step-done marker](../flow/GLOSSARY.md) that ends a step's reply; it says which archived conversations, those on a flow or a tool included, are on this computer, for the list of the archives, without the server; it says apart which conversations of a task the organisation's server holds, or why it gives none, and downloads one when the user opens it. None of them starts or recreates anything, and a download is all they write (ADR-0291, ADR-0292).

An archived task keeps its [Labels](../label/GLOSSARY.md) and its costs: its page shows them without a way to change them, a row of Costs opens that page without restoring the task, and the list of the archives shows the labels and finds a task by them.

## Language

**Unattended archive**:
The archive of the task of a finished automation run, made with no user there to answer a question or accept a loss (ADR-0294).
_Avoid_: auto-archive, silent archive

**Archive run**:
The record of how far the cleanup of one archived task has got, and why it failed, if it did.
_Avoid_: archive job, removal row, archive state

**Archive outcome**:
How the cleanup of an archived task ended, done or failed.
_Avoid_: archive result, archive status

**Restore**:
Putting an archived task back on top of the list, then replaying the steps that bring back its worktree on the branch or the commit it was on, its documents, its unfinished flow runs, its `launch` and its session; putting the missing worktree of a task that is not archived back, on its kept branch or on a new one started from the base, through the same steps (ADR-0092); or putting an archived session back under its task, off.
_Avoid_: unarchive, recreate, revive

**Restore run**:
The record of the step a restore has reached, and of the cause it failed for, if it did. Its kind says what it brings back: an archived task, a missing worktree on its kept branch, or a missing worktree on a branch started again from the base it names (ADR-0092).
_Avoid_: restore job, restore state
