---
status: accepted
---

# 0236 — The checkout tasks of a repo share its folder

[ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md) makes a checkout task work in the repo's own folder. The `worktree` table holds each path once, from the days when every task had a folder of its own, so the second Change this flow or New flow on a repo failed on that constraint, even after the first task was archived, and left a task with no worktree behind.

**A checkout worktree is a record, not a folder made for the task.** ADR-0218 gives a checkout task "no worktree of its own", and that still holds: git gets no worktree and no branch for it, and nothing is made, written in or removed from the repo's folder. The checkout worktree is the row that says which folder and branch the task works on, so the sessions and the terminal of the task find their place as those of any other task do.

**Any number of checkout tasks share the repo's folder.** Each has its own checkout worktree on that folder. None waits for another and none takes the folder over: they are sessions the user runs side by side in one checkout, as they could in two terminals. An archived one keeps its row, since its folder is the repo's and is never removed.

**A checkout worktree is stored under its folder followed by `#` and its task id.** The mark keeps the stored path unique with no change to the table, and only the worktree's mapper knows it: it adds the mark when it writes a checkout worktree and drops it when it reads one, so the domain and every other module see the folder. A row written before this decision holds the folder alone, and reads the same.

Set aside: dropping the constraint, which SQLite does only by building the table again, for a rule that still holds for every other worktree; one checkout task per repo, to which each change adds a session, which needs a rule for an archived or a busy one and belongs to the full cycle of editing a flow.
