---
status: accepted
---

# 0285 — A restart gives back the code from before its step, and the worktree can go back to any run

A restart played a step again over the files that step and the ones after it had already written, and nothing kept what the run was before. A task whose second run went wrong had no way back to the first one but git by hand, which left behind the documents and the files not committed. This changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md), "A restart replays from a step the run played": it now plays on the files from before that step. Retry still changes neither the files nor the branch.
- [ADR-0282](0282-a-run-that-goes-back-works-on-its-own-branch-from-a-checkpoint.md), "A run that plays a step of the earlier run again starts on `<branch>-run-<n>`" and "A switch is written down before it starts": two more moves use the same switch, its refusals and its undo.

**A restart goes back to the checkpoint taken before the step.** The worktree goes on the branch of the restarted run, even when it is on another run. When that branch is still at the commit of the checkpoint, the files change and the branch stays. When it got commits since, whoever made them, it does not move, and the run goes on on `<branch>-restart-<n>`, where `n` is the number of the restart. A run with no checkpoint before that step, played by an earlier version or in a sub-flow inside a lane, restarts on the files as they are, and the dialog says so.

**What the run was before its restart stays in the list of runs.** It keeps its branch, its files, committed or not, and its documents, under the run key `<run>-<n>`: `r2-1` is run 2 before its first restart. It is a row of `run_branch` and a last checkpoint, as for a run, so no table changes, and it is read, compared and worked from as a run is. Its documents move to `variants/_run@r2-1/`.

**Work from a run puts the worktree back on it, and plays nothing.** The run in the worktree is kept first, as when a new run starts, then the branch, the files, the index and the documents of the other come back. If its branch got other commits since, or another worktree holds it, it is left alone and the code goes on `<branch>-back-<n>`. It is refused while a run of the task is not over.

**The run in the worktree is the one last recorded on its current branch.** Two runs can share a branch, and the user can go back to the first while the second is the last played. The branch of each run is therefore recorded on every move, the latest first, and a restart reads the branch of its own run, never the one the worktree happens to be on.

**A command that runs in a terminal of the task is named, not stopped.** Its files change under it, which the dialogs of the three moves say in yellow with its name, read from the process group in front of each shell. A shell that waits is not told.

Rejected: resetting the branch to the checkpoint, which would take commits from a branch that may be pushed; a new flow run for each restart, which would number again runs the user knows and lose the rounds of a step; and refusing a move while a command runs, since a development server usually survives it.
