---
status: accepted
---

# 0255 — An archive keeps the uncommitted files, and a restore puts them back

[ADR-0284](0284-archiving-a-task-interrupts-its-unfinished-runs-and-a-restore-brings-them-back.md) has the archive of a task keep what the lanes of its unfinished runs held too, and the artifacts and `state:` paths git ignores.

Archiving a task deleted its worktree with whatever was not committed ([ADR-0088](0088-git-alone-removes-a-worktree-and-nothing-prunes.md), [ADR-0090](0090-an-archive-writes-its-run-first-then-cleans-the-worktree-in-order.md)), and a restore ([ADR-0091](0091-a-restore-answers-first-then-replays-four-steps-it-writes-down.md)) brought back the branch and the documents alone. Archiving is a tidying gesture: it must cost nothing.

**One commit, under a ref of Verdikt's own.** Once `teardown` is over and the documents are kept, the archive writes the uncommitted files of the worktree, modified, new and deleted, as a commit whose parent is the `HEAD` of the worktree, and names it `refs/verdikt/archived/<task>`. The user's branches, `HEAD` and index are never written, and Verdikt never pushes the ref. A worktree with nothing uncommitted writes no ref. The commit is built from a copy of the worktree's index, so git reads again only the files that changed, however large the repository. In that copy git looks again at every file it was told not to look at: one marked assume-unchanged, or skip-worktree while it is on the disk, one outside a sparse checkout, and one whose change date the repository has git ignore. The marks themselves are not kept.

**A worktree whose files cannot be kept is not deleted.** The cleanup then fails as `uncommitted`, the worktree stays, and the next start tries again, as for any failed cleanup. A folder git no longer holds as a worktree has nothing to keep: the cleanup goes on, and the removal leaves that folder on the disk.

**A restore writes the files, then drops the ref.** Right after the worktree is recreated, the difference between the parent and the commit is written on the disk: the files come back uncommitted. They are merged with what the worktree holds then, whether the branch moved or the removal had failed and the worktree was written to since. Where both changed the same file, whether its text, a binary file, a deletion or a rename, the archived version comes back whole, never with git's conflict markers: it is the only copy of what the user had in hand, while the other version is in git. The outcome of the restore carries the paths and the commit that holds the other version, and the page says both until the user dismisses it. That commit is one Verdikt writes on top of the archived one, with the other version of those files alone, kept under `refs/verdikt/replaced/<task>/<commit>`, which nothing deletes: `git show` on it gives what differs from what the user got back, a file the branch deleted included, whether the other version was committed or not. When the branch was deleted meanwhile, the restore fails as `branch-missing` with the commit of the uncommitted files, and the page says how to make the branch again from its parent. A put-back that fails keeps the ref and fails the restore as `uncommitted-not-put-back`; restoring again tries again. An archive that finds a ref still there puts it back first, so it is never written over.

Consequences: what was staged comes back unstaged. A file git ignores, such as `node_modules` or an `.env`, is not kept, as before, and the dialog counts none. The ref stays in the repository for as long as the task is archived. What a lane worktree held uncommitted still goes at the archive ([ADR-0244](0244-a-restart-finishes-what-a-flow-run-left-and-a-lane-loses-nothing.md)).

Set aside: `git stash`, whose one list is the user's; a commit on the task's branch, which the user would see and might push; and a copy in the app's data, which would lose the modes and links git keeps, and grow with the size of the files.

This amends ADR-0088, ADR-0090 and ADR-0091.
