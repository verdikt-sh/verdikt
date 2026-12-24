---
status: accepted
---

# 0249 — A flow that says `task: false` runs in the checkout

Every flow launched from New task got a worktree and a branch of its own. A flow that tidies notes, reads logs or answers a question has nothing to isolate: the worktree costs a checkout and a `launch`, leaves a branch nobody merges, and hides from the flow the files the user has not committed.

**A flow says it in its file, with `task: false`.** It is a key of the format, beside `permissions:` and `keep:`, since where a flow works is a property of what it does, not a choice to make again at each launch. Without the key, or with `task: true`, a flow gets its worktree as before.

**Its launch starts a checkout task.** The [checkout task](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md) of Change this flow already is a task on the repo's own folder that Verdikt never writes a task folder in, runs no `launch` for and never removes. A checkout flow uses it as it is: the run, its sessions, its archive and its restore go through the same code as any other task, and the task list shows it with an icon. The task keeps no less than another: only its folder is the user's.

**The key only counts when a launch makes a task.** Launched in a task that exists, or called by a `flow:` step, the flow runs where that task works: a task has one folder.

**Agents know the key and write it only when asked.** The texts of New flow and Change this flow describe it with that rule, since a flow that works in the user's files by default would undo the isolation tasks are for.

Set aside: refusing at load a checkout flow with a variant step or lanes, which need a worktree of the task's own and fail when they start; a choice at launch, which would put a question before every flow for the few that need it; a task hidden from the sidebar, which would leave a running flow with no place to follow it.
