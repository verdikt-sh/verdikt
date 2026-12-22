---
status: accepted
---

# 0218 — A local copy of a flow sits beside its base, and is changed in a checkout task

[ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) reads a project flow at the repo's base ref and lists a flow whose working-tree file differs as a local draft, in place of the base flow. A user who edits a flow locally then lost the base version from the list, could not tell what differed, and had no way back but git. Changing a flow meant opening its YAML by hand, outside any task.

**The base flow is always listed, with its local copy beside it.** A project flow whose files in the working tree differ from the base, its YAML or a script it names, keeps its entry read at the base, and the entry carries a local copy: the files that differ, and whether the flow exists only locally. A flow missing from the base stays a local draft, listed from the working tree alone. The Flows page shows the local copy in a Local changes card with the diff of each file and the catalogue's check of the local version.

**A launch runs the base flow unless the user picks the local copy.** New task, the flow form and ⌘K launch from the base ref by default; a flow with a local copy offers a Run from choice (base, with its ref and short commit, or the branch of the checkout, with the count of files that differ), and ⌘K a second row for the local copy. A local draft launches only from the working tree. Adding a session to a task, the composer and the suggestions launch from the base. The flow run keeps the source it was read from, and the task's flow banner shows it: the base ref and its commit, or "working tree".

**Discarding a local copy restores its files from the base commit.** The files that differ are restored from the commit the base ref names, and the files the base does not have are deleted. A flow that exists only locally is not discarded this way. Verdikt still never writes a flow's text itself: a discard puts back what the base holds, and a change is made by Claude Code in a session.

**Change this flow starts a checkout task.** A checkout task is a new kind of task that works in the repo's own checkout, on the branch it is on, with no worktree of its own: Verdikt makes no worktree for it, runs no launch or teardown script in it, writes no task folder, documents or locked copies in it, and never removes the folder. Its first session asks Claude Code to change the flow from what the user typed, and names the branch. A change to a flow is then a change in the working tree, which shows as the flow's local copy at once; a worktree of its own would keep the change out of the catalogue until merged. It is offered for project flows only: an organisation flow or a personal flow is not in the repo's working tree.

**This amends [ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md)** in its paragraph "A working-tree flow that is not at the base is a local draft": a working-tree flow that differs from the base is now a local copy beside the base flow, and only a flow missing from the base is a local draft. ADR-0190 stays accepted for the rest. It also amends [ADR-0164](0164-flows-are-yaml-files-read-from-the-project-and-the-users-folder.md) in its paragraph "Verdikt only reads flows": the detail of a project flow with a local copy offers Discard, and every project flow offers Change this flow. ADR-0164 stays accepted for the rest.

Set aside: running `verdikt flow check` from the session, which comes with its command; a Run from choice when a run is played again; editing a flow from its graph; a Settings text for the Change this flow prompt.
