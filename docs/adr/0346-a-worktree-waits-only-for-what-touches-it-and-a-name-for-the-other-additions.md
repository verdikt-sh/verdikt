---
status: accepted
---

# 0346 — A worktree waits only for what touches it, and a name for the other additions

[ADR-0088](0088-git-alone-removes-a-worktree-and-nothing-prunes.md) ran everything that touches the worktrees of one repository in one line per worktrees folder. Git deletes a worktree file by file, so with an ordinary `node_modules` a removal lasts seconds, and a task created or restored right after an archive had no worktree, so no agent, until every removal of that repository had ended.

This replaces two rules of ADR-0088, which stays accepted for the rest: the removal and the creation of one repository's worktrees no longer run one after the other, and recreating, keeping documents and putting them back no longer run in the repository's line. Git still deletes alone, the guard still runs first, nothing prunes.

**One line per worktree, by its path.** Whatever reads or writes one worktree as a whole runs in it: its creation from the moment its name is picked, its removal, the clearing of a failed try, its recreation, keeping and putting back its documents and its uncommitted files, writing its locked copies. So a restore still waits for the removal of its own worktree, and what comes for a worktree being made waits until it is made. The row is read again when the turn comes, and work whose worktree has moved to another path starts over in the line of that path.

**One line per repository for what adds a worktree.** A creation picks a folder and a branch that are free, and a recreation checks that no other worktree has its branch, so each needs the one before it to be finished. They keep running one at a time.

**One line per repository for the removals between themselves.** Nobody waits for the second of two archives, and deleting two folders at once only loads the disk. Nothing that adds a worktree waits in it.

**A creation never takes a folder something still works on.** A name was already avoided when a row, git's list or the disk holds it. A creation now also avoids every path whose line is busy, so it can never be handed a folder a removal is deleting, whatever the other three say. It also means that a creation, which holds the line of the additions, never waits for the line of a worktree. The other work takes the line of its worktree first, then the one of the additions or of the removals, so no two of them can wait for each other.

**A branch about to be free is waited for.** Git gives a branch back only once the worktree that holds it is gone. A recreation that finds its branch in a worktree whose line is busy waits for that line, then tries once more, as it did when both shared a line; otherwise it answers `branch-elsewhere` at once.

**A git that crosses another one is run again.** Git now removes one worktree while it adds another in the same repository, as the lanes of a flow run already did. Its own files are not guarded against that: a command that lists the worktrees fails when it reads the entry of one half added or half removed, and an addition fails when the removal of the last other worktree takes away `.git/worktrees` under it. Both fail before they touch a worktree, so the git module runs a command that says so again, four times at most. An addition that had already made its branch goes on with it, only when that branch is on the commit it starts from.

Set aside: renaming the folder away, then deleting it later, which would answer sooner still but has Verdikt move and delete files that git alone may remove; removals in parallel; one line for everything with the creations let ahead, since a removal under way cannot be paused.
