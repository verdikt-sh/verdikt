---
status: accepted
---

# 0247 — A flow is written and changed in flow conversations, kept out of the tasks

A change to a flow opened a checkout task ([ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md)), and so did a new flow ([ADR-0219](0219-a-new-flow-is-written-by-claude-in-a-checkout-task-or-opened-empty-in-the-editor.md)). The user left the flow for a task to answer Claude, the task list and the organisation's board filled with tasks that were no work to follow, and only the last change of a flow was kept ([ADR-0220](0220-a-flow-change-is-shown-as-a-graph-against-the-file-before-it-or-the-base.md)). A personal flow could not be changed with Claude at all, and a new one needed a connected repository.

**A flow conversation is a checkout task no list of tasks holds.** Underneath, it is still a checkout task with its session: the terminal, the permission requests, the notifications, the archive and the restore work as they do for any task, with nothing written twice. A row of the host's `flow_conversation` table, under the id of the task, says it is one, with the flow, the request, the session and the text of the flow file as it stood just before. The task list answers these conversations apart from its tasks, so the sidebar's task sections, the board, the command menu and the screen the app opens on never see one. The Edit with Claude page holds the conversation on the left and the flow on the right, and the user never leaves it while Claude works.

**A flow has as many conversations as were opened.** None replaces another. Each reopens on its own changes, compared with the file it started from, and keeps its transcript once its flow is gone, and each is archived and restored alone.

**A flow conversation is always Personal.** It is written under the local identity whatever organisation the screen shows, so no outbox takes its task, its comments, its documents or its activity. Those a version before this one sent are withdrawn: when the host starts, each is given back to Personal and its deletion is kept in the `sync_withdrawal` table, which the outbox of its organisation serves until the server acknowledged it. The copies of a conversation's transcript the server already stored stay there, since the server has no way to delete one.

**A personal flow is changed in the user's folder.** The conversation of a personal flow works in `~/.verdikt`, on no repository and no branch, so writing one needs no connected repository. Its checkout worktree has no repo. An organisation flow stays read-only.

**Claude checks its own file.** The session of a flow conversation, and no other, may run `"$VERDIKT_COMMAND" flow check`, which answers what the flow catalogue reads in the file: it passes, or the first problem with its line. Both prompts, to write and to change, hold the whole flow format with an example, shown in Settings, and ask Claude to run the check until it passes.

**Delete replaces Discard.** A project flow neither at the base ref nor committed in the checkout is deleted, with the scripts only it runs, even after it was launched and even when its file is broken; a personal flow always can be. An organisation flow never is. The conversation that wrote it is archived, those that changed it stay, and so do its past runs, since a run keeps the flow it started with. A flow that is committed is removed with git.

**A repository is disconnected, not deleted.** Its row keeps the date it was disconnected: it leaves the lists of repositories and of flows, its tasks keep naming it, its running sessions go on, and adding the same folder again clears the date.

**This amends** [ADR-0164](0164-flows-are-yaml-files-read-from-the-project-and-the-users-folder.md) in "Verdikt only reads flows", since it now deletes them too; [ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md) in "Change this flow starts a checkout task", which is now a flow conversation, for personal flows too; [ADR-0219](0219-a-new-flow-is-written-by-claude-in-a-checkout-task-or-opened-empty-in-the-editor.md) in "New flow asks Claude for the flow in a checkout task", "The New-flow screen follows the file" and "Discard removes what was written"; [ADR-0220](0220-a-flow-change-is-shown-as-a-graph-against-the-file-before-it-or-the-base.md) in "Verdikt keeps the flow file as it was before the last change", since it now keeps one per conversation, and in "Edit this flow shows it"; and [ADR-0183](0183-each-task-belongs-to-one-organisation.md), since a flow conversation belongs to Personal whatever organisation is shown. They stay accepted for the rest.

Set aside: a conversation of its own kind, with no task under it, which would write again the terminal, the notifications, the archive and the restore; hiding the conversations in the screens alone, which leaves them on the organisation's server; deleting a repository's row, which its tasks point at.
