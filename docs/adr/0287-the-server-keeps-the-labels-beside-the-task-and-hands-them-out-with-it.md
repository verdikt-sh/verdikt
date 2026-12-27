---
status: accepted
---

# 0287 — The server keeps the labels beside the task, and hands them out with it

A **Label** belongs to a task, and any app of the organisation must show the same ones. An owner or an admin also renames, merges or hides a label for everyone. The server therefore receives labels, keeps them and hands them out, while apps that do not know them keep working ([ADR-0007](0007-the-app-and-the-server-stay-compatible-until-a-floor-says-otherwise.md)). This record says in what shape, and who may write them.

**A label is a row of its own, changed key by key.** `task.label` names the keys it sets and the keys it removes, and touches no other. Two devices that change two keys of one task keep both, and on one key the last to arrive wins, as for every mutation ([ADR-0094](0094-the-server-applies-each-mutation-once-per-client.md)). `task.save` says nothing of labels, so an app that does not know them cannot erase them by saving a task.

**A pull hands out a task with all its labels.** A change of labels gives the task a new number, and the task goes down again with its whole list in the `labels` field. A removed label needs no **Tombstone**, a page never holds a label without its task, and an app that does not know the field reads the task as before.

**The owner of the task writes its labels, and so do the owner and the admins of the organisation.** This is a third way to attach to a parent, beside those of [ADR-0128](0128-only-the-owner-of-a-task-writes-its-documents.md). It rests on the permission `label:manage`, read at each push from the role the member has then. Another member is refused `SYNC.NOT_OWNER`, and anyone who cannot see the task `SYNC.PARENT_NOT_FOUND`, an admin included.

**A Label name is a synced row, and changes no label.** `labelName.save` keeps what one label is called now, or that it is hidden, under `label:manage` alone. The labels stay as they were set, so an Undo gives back exactly what was there, and a rename costs one row whatever the number of tasks. An app that does not know the table `label_name` skips it.

**The deletion of a task deletes its labels, in the same transaction.** That deletion is how a task goes back to Personal ([ADR-0286](0286-a-task-goes-back-to-personal-and-its-organisation-is-asked-to-forget-it.md)), so the server must forget the name of a client written on it, whatever the version of the app that asks. A label that arrives after is refused `SYNC.PARENT_NOT_FOUND`, and one that arrives at the same time waits on the row of the task. A task that comes back starts with no label, and its app sends them again.

**The server checks how a label is written, not what a person may type.** A key is in lower case and composed form, so two devices never write one key two ways, and a value is one line with no invisible character. The server leaves more length than the app, and takes the keys kept for Verdikt and an origin it does not know: a later app can use them with no update of the server.

The trade-off: one label changed sends the whole task down again, with all its labels, to every member. A task has a few labels, and they change rarely.

Set aside: the labels inside `task.save`, which an older app would erase and where two devices would lose one of two changes; each label as a synced row with its own tombstone, which leaves the key and the task of a label the server was asked to forget; rewriting the labels of every task at a rename, which could not be undone exactly and would send all those tasks down again.
