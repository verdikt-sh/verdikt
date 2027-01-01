---
status: accepted
---

# 0346 — Retry makes the worktree of a lane that has none

[ADR-0226](0226-lanes-own-worktree.md) says that a lane worktree that could not be made fails its lane with the reason, and that Retry plays every failed lane again. [ADR-0244](0244-a-restart-finishes-what-a-flow-run-left-and-a-lane-loses-nothing.md) says the opposite in its consequences: a step that plays a lane whose worktree is gone fails, and says to restart the run from the step that started the lanes. Only the start of the step made lane worktrees, so one `git worktree add` that failed once, on a full disk or a lock, left a Retry button that could never work, and the only way on was to skip the lane or to play the good ones again.

**Retry makes the worktree of a failed or interrupted lane that has none, then plays the lane.** It is made as at the start of the step: from the start commit the step run keeps, with the task folder and the `state:` paths cloned from the task's worktree as they are at that moment. A lane that has its worktree keeps it, edits included, and starts without waiting for the others. When the worktree cannot be made, the lane fails again with the reason of that try, and Retry stays.

**A lane worktree is ready once it is filled.** It stays in creation until the task folder, the `state:` paths and its artifacts folder are in, so what a quit cuts short is removed at the next start, as ADR-0226 says, and never taken for a whole one. The lane it was for reads as interrupted, with Retry.

**The run does not wait for git.** The worktrees are made outside the line of the run, as at the start of the step, so Stop answers at once and a quit is not held. Once they are made the run is read again: when it is over, they are removed, as lanes no run took; when its task was turned off meanwhile, the lane is interrupted and keeps its worktree for the next Retry. One Retry at a time makes worktrees for a run, and only for lanes that still have none.

Consequences: a lane never plays in the task's worktree, as before. If a lane that had played lost its worktree, Retry starts it again from the start commit: what it had left is still under its ref (ADR-0244) and is not put back. The message that says to restart the run stays for a step run that kept no start commit, and for a worktree whose folder was deleted by hand.

Set aside: playing the whole step again, which throws away the lanes that worked; and a phase of its own for the run, stored and asked again after a restart, which needs a migration for a case Retry already covers.

This replaces the sentence of ADR-0244, Consequences, on a step that plays a lane whose worktree is gone. The rest of ADR-0244 and ADR-0226 stands.
