---
status: accepted
---

# 0248 — A session on a member task picks it up as it launches

Working on a **Member task** took two steps: "Pick up" on its page, with a repository to choose there, then a new session. The first step named a mechanism, a worktree and copies of the member's documents, that nobody asks for: what they want is a session. The page also showed the documents alone, while the **Card** of the same task on the **Board** said more: its flow, its sessions, its outputs, its comments. This ADR amends [ADR-0133](0133-a-picked-up-task-keeps-its-id-and-locks-its-documents.md), [ADR-0144](0144-a-picked-up-task-shows-the-member-task-and-can-be-put-down.md), [ADR-0145](0145-a-picked-up-task-follows-the-state-of-its-member-task.md) and [ADR-0184](0184-a-picked-up-task-turns-on-and-off-with-a-state-kept-on-this-device.md) where they describe the page; what a **Picked-up task** is, its locked copies and its state stay.

**Launching a session picks the task up.** The page of a member task has a "Sessions" column with my sessions on it and "New standalone session", as the page of a task of mine. Launch runs `team.pickUp`, which makes the worktree and the locked copies, then `session.create`, behind a session page that opens at once; when the pick up is refused, the prompt is given back. Nothing on screen says "pick up" any more. The term stays the one of the code and the contract, where it names what happens to the task.

**The repository is chosen beside the model, until there is a worktree.** The new session page of a member task shows the repository `team.pickUpRepo` matches, or "Choose a repository" when none does, and Launch then opens that list instead of launching. `team.pickUpRepo` answers `settled: true` once the worktree of the task was made: its repository is the worktree's, whatever matches the task now, and the page no longer offers to change it.

**The page says what the member is doing, the card says less.** `team.task` carries the **Task activity** of the member task, so its page shows the flow, the current step, its state and the number of sessions above the documents. A card keeps its title, its number of documents, its date and its progress: its outputs and its open comments, which nobody read there, are gone from the board, and the contract no longer counts open threads per card.

**The sidebar section is "Teammates' tasks", and its row offers "Remove from sidebar"**, which is still **Put down**. Launching a session on the task again brings it back with its worktree and sessions.

Set aside: picking up in the background when the page opens, which makes a worktree for a reader; cloning a repository missing from this device, and the clone command the pick-up card offered to copy, which went with it; listing on its page the sessions of a task removed from the sidebar, which come back with the next launch.
