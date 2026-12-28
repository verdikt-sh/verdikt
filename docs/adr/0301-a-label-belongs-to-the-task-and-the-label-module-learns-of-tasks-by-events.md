---
status: accepted
---

# 0301 — A label belongs to the task, and the label module learns of tasks by events

People want to say what their work was for, so they can later read what a client, a project or a budget took. A **Label** says it: `client=Acme`, or a key alone.

**A label is on the task, whole.** Not on a session, a run or a step. A task is what a person opens for one piece of work, and one place to write means one place to look. The cost: a task that served two clients cannot be divided between them, so the second one takes a task of its own. No label is required, their number has no limit, and a client or a project is an ordinary label, with no screen, table or rule of its own.

**A task has one value at most for each key.** Work grouped by a key then counts each task once. Setting a key again replaces its value.

**One grammar, shared.** `@repo/sdk/label` says what a key and a value may hold, and when two labels are the same. It is pure and imports nothing, so the core refuses what the UI refuses, for the same reason, and the domain of the core may import it, as it does `@repo/sdk/variant-path`. Keys are kept in lower case. Values are kept as typed and compared without their case.

**The label module knows the tasks, and the tasks do not know it.** Labels are rows of a table of their own, `task_label`, and not a column of `task`: an older app that saves a task cannot erase labels it does not know, an archive and a restore leave them alone, and the task module, which many others already import, gains no dependency. The label module asks `TaskService` and `TeamService` which organisation and which member a task is of, and follows the events a move and a Return already publish. When it handles one, it reads where the task is now instead of trusting the event, so two moves in a row end in the right place whatever their order.

**Each label row carries the organisation of its task**, so the labels an organisation uses are counted in one query. That is a copy, and it can lag: an app stopped between the move of the task and the handling of its event leaves it behind. So the module compares the two at each start, in one read of the labels and one of their tasks, and corrects what differs. The labels of a task are read by its id, so they show right even meanwhile; only the count of the labels an organisation uses waits. In Personal the labels are counted on the tasks it lists: once a session ended, the rows of an organisation also hold labels of tasks of other members, which Personal does not show. A Leave announces no event for each task, so the sync calls the label module, as it calls the other modules that hold rows of an organisation.

**A task its member took back loses its labels on the other devices.** Its organisation forgets it (ADR-0286), so the sync pull hands the label module the tasks of other members whose deletion it brought, and their labels are deleted. Such a task that was picked up stays listed, but takes no label any more, from an owner or an admin either: the label would count for an organisation that forgot the task. The team module says so, by what the pull left of the task, and not the state the picked-up task shows, which follows only the organisation on screen and stops once the task is put down. A task that only left the sync window, archived for more than 30 days (ADR-0104), is still a task of the organisation: it keeps its labels, and they still count among those used.

**The owner of a task changes its labels, and so does an owner or an admin of its organisation.** Another member reads them, even on a task they picked up. Once the session of the organisation ends, its tasks are shown with Personal, and only the ones that are mine can be labelled: a role is known only while the organisation is attached, and a task of another member does not become mine because it is not.

Set aside: labels as a column of the task, for the reasons above; a list of labels to manage before using one, which asks for work before the first label; `task` calling `label` when a task moves, which would make the two import each other.
