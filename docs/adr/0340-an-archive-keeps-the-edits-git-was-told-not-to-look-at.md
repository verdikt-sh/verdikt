---
status: accepted
---

# 0340 — An archive keeps the edits git was told not to look at

An archive builds its commit from a copy of the worktree's index ([ADR-0255](0255-an-archive-keeps-the-uncommitted-files-and-a-restore-puts-them-back.md)), and that copy carried what the index tells git to leave alone. The archive ended well, the worktree was deleted, and the edits of those files were gone for good. This extends ADR-0255, "One commit, under a ref of Verdikt's own", and holds for a lane worktree too ([ADR-0284](0284-archiving-a-task-interrupts-its-unfinished-runs-and-a-restore-brings-them-back.md)); the rest of ADR-0255 stays as it is.

**In the copy, git looks again at every file it was told not to look at**: one marked assume-unchanged, one marked skip-worktree while it is on the disk, one outside a sparse checkout, and one whose change date the repository has git ignore. The marks themselves are not kept. A file marked skip-worktree that is not on the disk was left out rather than deleted, so the archive never records it as deleted, even when a person marked the file and then deleted it.

**A change only the index holds is kept.** A file outside a sparse checkout can be staged and then leave the disk, after `git add --sparse` and `git sparse-checkout reapply`, `git mv --sparse`, a merge or a soft reset. Its staged version goes in the commit, and a restore writes it on the disk, unstaged like the rest. For a file that is on the disk, the version on the disk is the one kept, as before. When that staged version cannot go in the commit, for instance because a file now stands where its folder was, the archive fails as `uncommitted` and the worktree stays.

**A nested repository is read the same way**, from a copy of its own index, and an edit found there keeps the worktree as `uncommitted`. Its clean filters are emptied during that reading: a repository inside a worktree does not get to run a program because the task is archived.

**The copy is always a full index.** With a sparse index, git holds a left-out folder as one entry. `git update-index --index-info` then adds a file beside that entry and writes a tree that names the folder twice, and `git restore` finds no file inside the folder. Verdikt sets `index.sparse=false` for its own copies and for the files it writes back. This costs the time to expand the index, once per command, in a repository that uses a sparse index.

Consequences: a restore may write on the disk a file the sparse checkout leaves out, since that is the only place where the user can find it back. A checkpoint and a variant still do not look at the hidden files: nothing is deleted after them.

Set aside: refusing the archive whenever a file is hidden, which would make archiving fail for good in every sparse checkout; and keeping the user's index as a file beside the commit, which would bring back the marks and the staging, but whose objects git would prune since no commit reaches them.
