# Checkpoint

Keeps the code of each flow run of a task, and puts the task's worktree back on it. `CheckpointService` takes a **Checkpoint** before each step a run plays and one more when the run is left, says on which branch the next run would start, and makes the **Code switch** that puts the worktree on it, back on a run it left, or back before a step of a run that restarts, whose code until then is kept as a **Run before a restart** (ADR-0285). It also reads the **Code of a run** without touching the worktree, the index, a branch or a ref. It knows a run by its key only: the flow module tells it which run plays, which step comes, which files the next run takes along, and whether a restart was saved. A task worked on in the user's own checkout has no checkpoint and never changes branch.

The invariants of ADR-0282 hold here: taking a checkpoint moves neither the branch, the commits nor the index; a file git ignores is neither kept nor deleted, not even one only the code the switch goes to ignores; a switch writes nothing before everything it would replace is kept; and one cut short at any moment is put back at the next start. A last checkpoint is never lost: the one it takes the place of stays under a ref of the task.

## Language

**Checkpoint**:
What the worktree of a task held just before a run played a step, uncommitted and new files and the task's documents included, with what was staged, kept as a commit under a ref of Verdikt's own.
_Avoid_: photo, backup, snapshot of a step, restore point

**Last checkpoint**:
The checkpoint of a run taken when the worktree leaves it for another run or when it restarts, which holds everything the run and the user did there until then.
_Avoid_: final snapshot, end state

**Code of a run**:
The files a flow run holds now, the task's documents aside, uncommitted and deleted ones included: those of the worktree when the worktree is on that run, those of its last checkpoint otherwise.
_Avoid_: run diff, result of a run

**Start of a task**:
The commit at which the branch of a task left the branch it came from.
_Avoid_: base, origin

**Run branch**:
The branch the worktree was on the last time a run played a step there, or came back to it.
_Avoid_: working branch, run ref

**Code switch**:
The change of the worktree's files and branch to those of another run, or to those from before a step of the same run, written down before it begins so it is either finished or put back.
_Avoid_: checkout, rollback, reset

**Run before a restart**:
What a flow run was when the user restarted it from a step: its branch, its files and its documents, kept under a key of its own, and which can be read, compared and worked from as a run can (ADR-0285).
_Avoid_: former attempt, old run, archived run

**Documents of a run**:
The task's documents as a flow run holds them; those the next run does not take along are held apart from its own (ADR-0282).
_Avoid_: archived documents, old documents
