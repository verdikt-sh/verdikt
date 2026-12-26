---
status: accepted
---

# 0277 — A flow launch opens the task page at once, and task.md tells it

Launching a flow from New task left New task on screen until the worktree was made, up to several seconds, with nothing that said the launch had begun. A task without a flow already opened its session page at once. Its `task.md` held the bare command, `/ship`, which says nothing of what was asked: neither the inputs, nor the branch, nor what would run.

**The page opens before the task exists.** Once the start question is answered ([ADR-0272](0272-launch-sh-is-asked-about-before-the-task-exists.md)), the page puts the task in its list, opens the task page, which says "Creating the worktree…", and only then waits for the host. When the first step exists, the page reads it while the task page still shows, then replaces the task page with it, so no empty page shows in between. It goes there only while the user is still on that task page. A refused launch takes the task out of the list and, when the user is on a page of that task, comes back to the New task screen it left, its fields filled in. The host's API does not change: the page already chose the id of the task.

**`task.md` holds a launch note**: the title, the command, the branch the worktree starts from, the inputs that have a value, and the steps with their type and their script or skill. It is written from the run as it is kept, where a secret input is already `••••`, so its value cannot reach the file. A flow that runs in the checkout still writes no file, and a task without a flow keeps its prompt.

**The worktree keeps the text.** A retry and a restore must write the same `task.md`, but the title can change, and so can the branch a remote calls its main one. The text is therefore a column of the `worktree` table, which only the host has, rather than worked out again. It is empty when `task.md` is the prompt, which the first session already keeps, and for the worktrees made before this decision. Only when the app stopped before that row was written is the note worked out again, from the run the launch had kept, with the title and the start branch as they are then. A note tells the launch, so it still names the branch chosen then when a retry has to start from another one because that branch is gone.

This amends the section of [ADR-0092](0092-a-missing-worktree-is-read-never-stored-and-comes-back-through-a-restore-run.md) that writes `task.md` back from the first prompt: it is now the text the worktree keeps, or else that prompt. The same goes for the sentence of [ADR-0102](0102-a-restore-puts-back-the-server-s-documents-before-the-kept-copy.md) on where that text comes from; its order, the server, the kept copy, then `task.md`, does not change. Both stay accepted for the rest.

Set aside: a loading state on New task, which keeps the user on a form that is already sent; answering the launch before the worktree is made, which would change what every caller of `task.create` waits for; and keeping the text with the task, whose table is synced with the server.
