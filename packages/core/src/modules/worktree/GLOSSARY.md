# Worktree

A worktree is the folder of its own in which one task works on a repo, on a branch of its own. `WorktreeService` carries the context, from the making of a task's worktree to its removal and recreation, with the files and the task folder it holds and the documents kept while it is gone. Each worktree is one row of a table only the host has (ADR-0025). `CreateWorktreeInput.base` gives the function that fetches the repo's base ref and answers the **Base** the worktree starts from and records, read before the worktree's turn in its repo's line, its commit read again from the new branch once it is made; one that fails leaves the worktree made as before this function existed and recorded with no **Base** (ADR-0266). A worktree made for a task picked up from another member is made like any other, from the repo's base ref, and `CreateWorktreeInput.lockedCopies` gives it the **Locked copies** to write, flat and read only, in its task folder under `.verdikt/tasks/` (`LOCKED_COPIES_ROOT`), before it is ready, 10 s at most, never failing it; `WorktreeService.writeLockedCopies` writes them again, through `LOCKED_COPIES_DISK_PORT`, the only writer of that folder, and `WorktreeService.lockedFolderOf` gives its absolute path, or `null` while the worktree is not ready (ADR-0133). `WorktreeService.taskFolderFileOf` owns the rule of a file right in a task folder, `.verdikt/tasks/<folder>/<name>`, giving its folder and its name, or `null` for any other path; the team and the export ask it rather than read the path themselves. `WorktreeService.deleteTaskFile` deletes one file right in a task folder and answers `deleted`, `missing` when no regular file is there (a folder and a symbolic link are never deleted), `read-only` when the disk does not let the task folder be written, or `refused` for the initial prompt, a name that is not one segment, or a worktree not ready.

## Language

**Worktree**:
The folder of its own in which one task works on a repo, on the task's own branch.
_Avoid_: clone, sandbox, copy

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
The uncommitted files a removal would lose, with the lines each adds and removes (ADR-0088).
_Avoid_: dirty files, diff, changes

**Base**:
The ref a worktree started from and the commit its branch started at, recorded with whether its fetch failed (ADR-0266).
_Avoid_: starting commit, fork point

**Recreation**:
A task's worktree brought back at its same path, locked for its task: one Verdikt removed at archive (ADR-0088), or one whose folder went missing outside Verdikt, on its kept branch or on a new branch from its **Base** when that branch is gone too, or from the repo's base ref when its **Base** is gone or was never recorded (ADR-0092, ADR-0266). It is the worktree's step of the user's restore, not the whole of it.
_Avoid_: restore, re-add, rebuild

**Missing worktree**:
A ready task's worktree whose folder is no longer on the disk, while the task is not archived and no restore of it is under way (ADR-0092).
_Avoid_: deleted worktree, lost worktree, broken worktree

**Kept documents**:
The copy of a task's chosen documents, kept in the app's data outside every worktree, whole or not at all, so that they outlive its removal and are put back in its recreated worktree without overwriting a file already there (ADR-0088). A path left out is skipped as missing, outside the worktree, or unreadable (ADR-0090).
_Avoid_: backup, snapshot

**Worktree failure**:
Why a worktree could not be made, as one of a closed set of reasons kept with the worktree; a worktree is never made again on its own.
_Avoid_: error, crash

**Interrupted**:
The worktree failure of a worktree whose host stopped while it was being made.
_Avoid_: aborted, cancelled

**Place**:
The worktree a task works in once it is ready, seen from outside the worktree module.
_Avoid_: location, cwd

**Locked copies**:
The **Locked copies** of the team glossary, as the files of the task folder of a worktree (ADR-0133).
_Avoid_: shared folder, shared documents, colleague folder
