---
status: accepted
---

# 0251 — A local flow brings its scripts into the worktree of its task

A script step runs only when the file in the task's worktree equals the bytes frozen at launch ([ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md)), and the worktree starts from the base ref ([ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md)). A flow launched from its local copy, or a local draft, freezes the scripts of the working tree, which that worktree does not have until they are committed and merged. Its first script step then ended as missing or changed. The user had to commit a flow still being tried, or copy its files by hand.

**The scripts of a local flow come with it.** A launch from the working tree keeps the bytes of each project script the flow and its sub-flows name, its brought scripts, in the flow snapshot. Verdikt writes the ones the worktree lacks or holds in another version as it creates the worktree, before the first step. The files are uncommitted changes of the task's branch, like any the agent makes.

**A run again and a flow added to a task bring theirs too**, read at the base or in the working tree: a step added since the launch finds its script. Verdikt writes there a script the worktree lacks, and one it holds as the task got it, from the commit the branch started from or from an earlier run.

**A script the task changed keeps its change.** Such a script is never written over, and the task's version is the one frozen, asked about and run, as [ADR-0234](0234-a-flow-started-in-a-task-freezes-the-scripts-its-branch-holds.md) says. Nor is a script that a run under way uses. Verdikt looks at each file again as it writes it: a script changed since the user asked for the start refuses that start.

**This amends ADR-0234** in its paragraph "A script the branch does not have starts nothing", which now holds only for a task that works in the repo's own checkout, where Verdikt writes no file, and in what it set aside, writing a version into the worktree. A user who picks a flow picks its scripts, and what the task changed is left alone. ADR-0234 stays accepted for the rest. It also amends [ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) in its paragraph on the local draft: New task no longer warns that the worktree may lack the flow or its skills, which now come with it (ADR-0252).

Set aside: committing the scripts for the user, which writes in their history; running the frozen bytes without the file, which gives up what ADR-0204 protects; bringing the files a script reads, or those of a local MCP server, which nothing declares.
