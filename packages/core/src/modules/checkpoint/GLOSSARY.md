# Checkpoint

Keeps the code of each flow run of a task, and puts the task's worktree back on it. `CheckpointService` takes a **Checkpoint** before each step a run plays and one more when the run is left, says on which branch the next run would start, and makes the **Code switch** that puts the worktree on it. It knows a run by its key only: the flow module tells it which run plays, which step comes and which files the next run takes along. A task worked on in the user's own checkout has no checkpoint and never changes branch.

The invariants of ADR-0282 hold here: taking a checkpoint moves neither the branch, the commits nor the index; a file git ignores is neither kept nor deleted, not even one only the code the switch goes to ignores; a switch writes nothing before everything it would replace is kept; and one cut short at any moment is put back at the next start. A last checkpoint is never lost: the one it takes the place of stays under a ref of the task.

## Language

**Checkpoint**:
What the worktree of a task held just before a run played a step, uncommitted and new files and the task's documents included, with what was staged, kept as a commit under a ref of Verdikt's own.
_Avoid_: photo, backup, snapshot of a step, restore point

**Last checkpoint**:
The checkpoint of a run taken when the worktree leaves it for another run, which holds everything the run and the user did there.
_Avoid_: final snapshot, end state

**Run branch**:
The branch the worktree was on the last time a run played a step there.
_Avoid_: working branch, run ref

**Code switch**:
The change of the worktree's files and branch from those of one run to those another starts from, written down before it begins so it is either finished or put back.
_Avoid_: checkout, rollback, reset

**Documents of a run**:
The documents a run left behind, held apart from those of the run that follows it (ADR-0282).
_Avoid_: archived documents, old documents
