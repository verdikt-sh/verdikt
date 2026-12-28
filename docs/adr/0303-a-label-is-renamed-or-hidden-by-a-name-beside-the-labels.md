---
status: accepted
---

# 0303 — A label is renamed or hidden by a name beside the labels

Two people write `client=acme` and `client=acme-corp` for one client, or a value was a mistake. Somebody must be able to change it on every task at once, archived ones included, and take that back when it was wrong.

**A Label name says what a label is called now, and no label is rewritten.** The labels of a task ([ADR-0301](0301-a-label-belongs-to-the-task-and-the-label-module-learns-of-tasks-by-events.md)) stay as they were set. A row of `known_label_name` says that a value has another value now, that a key without a value has another key, or that a label is hidden. Each read follows the names, and a chain of renames ends at the last one. So a rename writes one row whatever the number of tasks, two devices that rename and label at the same time lose nothing, and an Undo of a merge separates the two labels again, which rewritten rows could not do.

**A merge is a rename to a name already used.** The dialog says so before, and with how many tasks. An old name typed again leads to the name it has now, and the dialog and the notice say that one. A label takes the spelling that name already has. When two labels of one task have the same name now, the one set last shows.

**A hide holds for the labels set before it.** `hidden_before` is an instant, later than every label it hides, even one set by a device whose clock is ahead. A person who sets the label again, or renames another one to it, sees it. For that, both are dated no earlier than the hide.

**A label set under an old name is written under the name it has now.** Otherwise an old habit, or a flow that was not changed, would bring back two names for one client. The files of the flows are not changed.

**Undo puts back the names the change replaced, with their date.** It says when the change was made, and a name changed again since is left alone, so an old notice never takes back a newer decision. When nothing is left to put back, it says so.

**The names belong to one organisation, or to Personal.** Only an owner or an admin of an attached organisation changes its names, since the change is for everyone; in Personal it is me. A task that moves takes its labels as they show, because the names it leaves behind do not follow it. Once the session of an organisation ends, its names still apply to its tasks in Personal, and nobody changes them there.

The row has the shape the server keeps ([ADR-0007](0007-the-app-and-the-server-stay-compatible-until-a-floor-says-otherwise.md)), and its id is computed from the organisation and the label, so two devices that name one label write one row.

Set aside: rewriting the labels of every task, which cannot be undone exactly and sends every task again; a rename of the key of labels that have values, which would merge whole groups of tasks and nobody asked for; an Undo kept in the database, since the notice that offers it does not outlive the page.
