---
status: accepted
---

# 0279 — The modified flow of a run is read in the worktree of its task

[ADR-0223](0223-a-run-again-is-a-new-flow-run-whose-kept-steps-are-copied-from-the-earlier-run.md) froze a run again from the flow at the base or in the local copy, whichever the user picked. A flow changed in the task itself, where an agent or the user works on it, was ignored: it was read on the start branch. And the action was always offered, to open a dialog that could start nothing.

**Run again with the modified flow reads one place: the worktree of the task.** The flow, its project skills, its scripts and its MCP servers are read there, committed or not, and the dialog has no Run from. A change on the base ref, or in the user's checkout, reaches the run once it is in the branch of the task, as any other code does.

**It is offered only when something changed.** The version read is compared with what the earlier run launched. When they are the same, the action is greyed with the reason under it. A change put back greys it again. The snapshot of a run also keeps the model and the effort of its launch and a digest of the code of its MCP servers, so that a default changed since, or a server whose code alone changed, is told apart; a run launched before that has none, and is compared without them.

**What the worktree cannot hold is read where it lives.** A personal flow, and a personal skill picked at launch, are read in the user's home; the project skills and MCP servers of a personal flow are read in the worktree. A flow launched from the working tree is not in the worktree, so it is read in the working tree again, over the start commit of the task as its launch did, except for what the task changed or deleted since that commit. The same goes for a run launched from a commit the branch of the task does not hold yet: what the task did not change is the version launched.

**Another A/B still picks its version**, so its dialog keeps Run from and the commits it compares. When the earlier run read the worktree, it reads the worktree again, with no Run from.

**A script the task deleted starts nothing** when the script is read in the worktree: the start is refused and names the file, since writing it back would undo the deletion.

This amends ADR-0223 in "A run again is a new row", for where the flow is read, and [ADR-0234](0234-a-flow-started-in-a-task-freezes-the-scripts-its-branch-holds.md) in "A flow started in a task that exists", whose flow file is read in the worktree too. It adds a source to those of [ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) and [ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md). It amends, for Run again with the modified flow alone, [ADR-0268](0268-a-task-starts-from-the-branch-the-user-chose-for-its-repo.md) in "A task records its start ref", for the branch the flow is read at, and in "The short commit is shown only where two versions of a flow are compared"; and [ADR-0251](0251-a-local-flow-brings-its-scripts-into-the-worktree-of-its-task.md) in its amendment of ADR-0234, for a script missing from a worktree the version is read in. All stay accepted for the rest.

Set aside: a Run from in the dialog, which asks the user where their change is when the task already says it; comparing the worktree with the base ref, which would offer the action for a change that has nothing to do with the run.
