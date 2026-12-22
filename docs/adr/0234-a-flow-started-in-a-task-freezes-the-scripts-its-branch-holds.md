---
status: accepted
---

# 0234 — A flow started in a task freezes the scripts its branch holds

A script step runs only when the file in the task's worktree equals the bytes frozen at launch, and a project flow freezes them at the repo's base commit ([ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md)). For the flow that creates a task the two agree, since the worktree starts from that base. For a run again ([ADR-0223](0223-a-run-again-is-a-new-flow-run-whose-kept-steps-are-copied-from-the-earlier-run.md)), or a flow added to a task, they do not have to: the base moved on, or the task changed the script. The step then ended as changed, and so did every Retry, since neither the frozen bytes nor the file ever moved.

**A flow started in a task that exists freezes the project scripts its worktree holds.** The flow file itself is still read at the base, or in the local copy the user picks. This covers what is compared with the worktree before it runs: the script of a script step, a refresh script and a notify script, in a sub-flow too. A workflow's `.js` runs from its frozen copy and is never compared, so it is still read with the flow file. The scripts of an organisation or personal flow are in no worktree and are read where they were.

**What the branch holds is what the start question shows.** The versions asked about, trusted, compared with the earlier run and frozen are the same ones, so a script the task changed is asked about with its diff before a run again, as at any launch.

**A script the branch does not have starts nothing.** The start is refused and names the file, instead of freezing a version the step would never find. A run again checks the scripts of every step, a kept one included: a route may come back to a kept step and **Restart** plays them all, and a run frozen without one of its scripts could do neither.

A script fixed on the base alone therefore does not change a run again until the task's branch has it; the dialog says the scripts run as the branch has them.

Set aside: running the frozen bytes whatever the worktree holds, which would run a script beside files of another version and give up what ADR-0204 protects; writing the base's version into the worktree, which would change the user's branch behind their back; freezing again on Retry, which would let a run play bytes nobody launched.
