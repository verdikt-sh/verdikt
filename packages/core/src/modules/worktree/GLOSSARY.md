# Worktree

A worktree is the folder of its own in which one task works on a repo, on a branch of its own; a checkout worktree, made by `WorktreeService.onCheckout`, is the repo's own folder instead, or the user's flow folder for a personal flow, ready at once, and announced by `CheckoutReadyEvent` rather than `WorktreeReadyEvent`, so nothing writes the task folder or documents into it (ADR-0218); the checkout tasks of a repo share that folder, each with a checkout worktree of its own (ADR-0236). `WorktreeView.kind` tells the two apart, `worktree` or `checkout`, up to the task list. `WorktreeService` carries the context, from the making of a task's worktree to its removal and recreation, with the files and the task folder it holds and the documents kept while it is gone. A worktree branches from the repo's base ref, or from the **Start branch** `CreateWorktreeInput.startRef` names, which its row records, so that making it again starts from the same branch, and the text of its `task.md` when that is not the prompt of the task, a flow's **Launch note**, which its row keeps too, so that a retry or a restore writes it again word for word (ADR-0277); `WorktreeService.startOf` gives that start branch with the repo (ADR-0268). `CreateWorktreeInput.refresh` is awaited first, outside the queue of the repo's worktrees, so that the refs it starts from are up to date, and a failure of it never stops the making (ADR-0290). Each worktree is one row of a table only the host has (ADR-0025). `WorktreeService.create` publishes, from one place and by the worktree's final status, `WorktreeReadyEvent` when a task's worktree is ready and `WorktreeFailedEvent`, with its failure, when it failed or could not be written down; `WorktreeService.failureOf` gives that failure for a task, or `null` while its worktree has not failed. `WorktreeService.onCheckout` writes the checkout worktree, then has its caller keep the task, then announces it, so a write that fails leaves no task behind. `WorktreeService.retry` shows the worktree of a task as being made from the moment it is called, then has its caller say what to make: the worktree again, under the name its title gives, once the folder its failed try left is removed, which its lock reason tells apart from any other, or a checkout worktree; it changes nothing when the worktree is ready or being made. The task folder is written, listed, deleted from and put back only where it lies inside the worktree, symbolic links resolved: a repo that commits a link leading outside on the way to it fails the making as `unknown`, the log says why, and the folder git had made is removed at once, while a restore logs it and goes on without the initial prompt. The failure `never-made` is shown for a task no worktree was ever written down for, and never stored. `WorktreeService.whenMade` waits until no worktree of a task is being made, so an archive never leaves one behind. `WorktreeService.settled` waits for a task's worktree, ready, a checkout or failed, until the caller drops the wait, so every module that waits for one waits the same way. A worktree made for a task picked up from another member is made like any other, from the repo's base ref, and `CreateWorktreeInput.lockedCopies` gives it the **Locked copies** to write, flat and read only, in its task folder under `.verdikt/tasks/` (`LOCKED_COPIES_ROOT`), before it is ready, 10 s at most, never failing it; `WorktreeService.writeLockedCopies` writes them again, through `LOCKED_COPIES_DISK_PORT`, the only writer of that folder, and `WorktreeService.lockedFolderOf` gives its absolute path, or `null` while the worktree is not ready (ADR-0133). `WorktreeService.taskFolderFileOf` owns the rule of a file right in a task folder, `.verdikt/tasks/<folder>/<name>`, giving its folder and its name, or `null` for any other path; the team and the export ask it rather than read the path themselves. `WorktreeService.deleteTaskFile` deletes one file right in a task folder and answers `deleted`, `missing` when no regular file is there (a folder and a symbolic link are never deleted), `read-only` when the disk does not let the task folder be written, or `refused` for the initial prompt, a name that is not one segment, or a worktree not ready. `WorktreeService.addLanes` makes the **Lane worktrees** of a `workspace: own` step, detached, at `<task worktree>.lanes/<run>/<folder>-<variant>`, each announced by `LaneWorktreeReadyEvent`, and `clearLanes` takes them all off the disk for an archive, forced even when git still locks one, each removal announced by `LaneWorktreeRemovedEvent`: those of the unfinished runs are put away, and `bringLanesBack` brings them back for a restore, announced again (ADR-0284); the lanes of one task are added and removed one call after the other, and git runs in the lane's own folder once the task's is gone; `removeLanesOfSteps` removes the lanes of the steps it is given once the **Left work** of each is kept, and the lanes a stopped host left being made are removed at the next start. A lane that could not be removed keeps its row, and `removeLanesLeft` tries it again, with the lanes of every run that is over; no lane goes while a process Verdikt started runs in its folder, closed to new ones meanwhile, nor, but for an archive, while another lane holds that folder; an archive forgets a lane git no longer lists even when its folder cannot be deleted, and logs that folder; the `.lanes` folders go once empty (ADR-0244). A lane's folder git no longer knows is deleted only when it lies strictly under its task's `.lanes` folder, symbolic links resolved; any other stays on disk and its lane is kept until the task is archived. The host alone keeps the lane worktrees (ADR-0226).

## Language

**Worktree**:
The folder of its own in which one task works on a repo, on the task's own branch.
_Avoid_: clone, sandbox, copy

**Checkout worktree**:
The worktree of a checkout task: the repo's own folder, on the branch it is on, which the checkout tasks of that repo share, or the user's flow folder, with no repo and no branch, for a personal flow (ADR-0218, ADR-0236, ADR-0259).
_Avoid_: root worktree, main worktree

**Lane worktree**:
The worktree of its own, beside the task's, in which one lane plays from the commit its step started on, never touching the task's worktree or branch (ADR-0226).
_Avoid_: lane clone, sub-worktree

**Lane put away**:
A lane worktree of an unfinished run that is off the disk while its task is archived, its **Left work** kept (ADR-0284).
_Avoid_: archived lane, parked lane

**Left work**:
What a lane worktree holds when it is removed, uncommitted files, documents, artifacts, state and the commits it moved away from included, kept as a commit under a run ref of its own as long as the task (ADR-0244, ADR-0282).
_Avoid_: leftovers, lane backup

**Worktree state**:
Where the making of a task's worktree stands: creating, ready or failed.
_Avoid_: status code, phase, step

**Branch name**:
The name of a task's branch, its first name and its slug joined by a slash, unique in the repo.
_Avoid_: ref, branch label

**First name**:
The name of the user that starts every branch Verdikt makes, taken from their git name in the repo or else from their name on this device.
_Avoid_: username, author, prefix

**Slug**:
The short form of a task's title that names its branch and its folders.
_Avoid_: handle, key, short name

**Task folder**:
The folder of a worktree that holds the task's documents, its initial prompt among them, and that git does not see.
_Avoid_: docs folder, notes folder

**Task folder watch**:
The attention Verdikt keeps on one task folder, and on nothing else of its worktree, while its task is on and a page looks at its documents.
_Avoid_: folder listener, folder monitor

**Worktree file**:
A file of a task's worktree, named by its path relative to the worktree, which never leads outside it, not even through a link.
_Avoid_: repo file

**Worktree file list**:
The relative paths of every file of a worktree, its task folder included, but its git files and the worktrees made inside it, up to a bound, which it says when it cuts.
_Avoid_: file index, file tree

**Lock**:
The mark git keeps on a worktree from the moment it exists, naming the task it belongs to, so that git never drops it on its own.
_Avoid_: pin, hold

**Removal**:
A task's worktree taken off the disk and out of git's books (ADR-0088).
_Avoid_: deletion, cleanup, prune

**Loss inventory**:
The uncommitted files a removal would take off the disk, with the lines each adds and removes (ADR-0088). A checkout worktree has none: its folder is the repo's or the user's and is never removed.
_Avoid_: dirty files, diff, changes

**Uncommitted copy**:
The uncommitted files of an archived task's worktree, with the artifacts of its runs and the state of its unfinished ones but no other ignored file, kept as a commit from its archive until its restore or its removal by hand (ADR-0255, ADR-0284).
_Avoid_: stash, autosave

**Detached ref**:
A ref of Verdikt's own that keeps the commit a removed worktree's detached `HEAD` was on, until the worktree is back on it (ADR-0090).
_Avoid_: backup branch, hidden branch

**Recreation**:
A task's worktree brought back at its same path, locked for its task: one Verdikt removed at archive (ADR-0088), or one whose folder went missing outside Verdikt, on its kept branch, on its detached commit (ADR-0090) or on a new branch from the start branch it recorded when that branch is gone too (ADR-0092). It is the worktree's step of the user's restore, not the whole of it.
_Avoid_: restore, re-add, rebuild

**Missing worktree**:
A ready task's worktree whose folder is no longer on the disk, while the task is not archived and no restore of it is under way (ADR-0092).
_Avoid_: deleted worktree, lost worktree, broken worktree

**Kept documents**:
The copy of a task's chosen documents, kept in the app's data outside every worktree, whole or not at all, so that they outlive its removal and are put back in its recreated worktree without overwriting a file already there (ADR-0088). A path left out is skipped as missing, outside the worktree, or unreadable (ADR-0090).
_Avoid_: backup, snapshot

**Copy set aside**:
Kept documents renamed rather than deleted: those that could not be read, so that the next copy of the task does not replace them, and those a **Storage move** takes away, until it is sure (ADR-0357).
_Avoid_: corrupt backup, quarantine

**Ignored file**:
A file or a folder of a worktree that git ignores, holding nothing git tracks, no repository and nothing of Verdikt's own (ADR-0352).
_Avoid_: junk, excluded file

**File set aside**:
An **Ignored file** moved into a private folder beside its worktree, about to be deleted, or put back when its removal is no longer asked for.
_Avoid_: trashed file, quarantined file

**Worktree failure**:
Why a worktree could not be made, as one of a closed set of reasons kept with the worktree; a worktree is never made again on its own.
_Avoid_: error, crash

**Interrupted**:
The worktree failure of a worktree whose host stopped before it was made.
_Avoid_: aborted, cancelled

**Place**:
The worktree a task works in once it is ready, seen from outside the worktree module.
_Avoid_: location, cwd

**Locked copies**:
The **Locked copies** of the team glossary, as the files of the task folder of a worktree (ADR-0133).
_Avoid_: shared folder, shared documents, colleague folder
