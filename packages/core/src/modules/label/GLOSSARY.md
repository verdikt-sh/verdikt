# Label

What the work of a task was for, in the person's own words: a client, a project, a budget, or anything else. `LabelSetAggregate` holds the labels of one task and refuses one its grammar does not accept; the grammar is `@repo/sdk/label`, pure, which the core, the host and the UI share. `LabelSetRepository` keeps them in the `task_label` table of the host's database, one row per label. `LabelEditService` changes them, one change after the other for one task: its owner may, and so may an owner or an admin of its organisation while it is attached, never another member, even on a task they picked up, and nobody once its member took it back. `LabelTaskService` asks the task and team modules which organisation and which member a task is of, and whether a picked-up one is still a task of its organisation, and they never ask it anything (ADR-0301): `LabelOwnerService` has a **Label set** follow its task on `TaskMovedToOrganisationEvent` and `TaskReturnedToPersonalEvent`, and looks again at each start for one a stop or a failure left behind; `LabelAskedService` writes the labels a task was created with on `TaskLabelsAskedEvent`, and logs those it could not write, and a **Leave** of the sync module calls `LabelService.leaveOrganisation`. The sync pull calls `LabelService.forgetMemberTasks` for the tasks of other members that were deleted, taken back to Personal among them; a task that only left the **Sync window** keeps its labels, which still count. An owner or an admin of an attached organisation, and I in Personal, may rename a label for everyone, merge it into another, or hide it: `LabelRenameService` writes that in the **Label names** of the organisation, `LabelNamesAggregate`, which `LabelNamesRepository` keeps in the `known_label_name` table, one row per **Label name**, and never in a **Label set**, so an **Undo** gives back what was there (ADR-0303). Every read shows a label under its **Label name**, a label set by hand is written under the name it has now, and a **Label set** that follows its task takes the names it shows. `LabelReadService` lists the tasks of Personal or of one organisation with their labels, and the **Used label**s there, which `UsedLabelsDomainService` ranks, with what each old name is called now, so a rename to one says what it merges with; in Personal it counts them on the tasks it lists, so the labels of another member's task count there only when I picked it up. `LabelService.shownOn` gives the labels every task shows, and `LabelService.renamedIn` what each old name is called now, both for the costs by label. A flow, a step and an agent fill a label through `LabelEditService.fillIn`, which writes an empty key and never replaces the value another one wrote (ADR-0318): `LabelAskedService` hands it the labels of the flow a task or a session starts, after those a person gave, and `LabelFillService` the ones a step found, on `FlowLabelsFoundEvent`, and those an agent or a script step gives with `verdikt label set`, which the short `label` of its **Agent command** reaches too: `SetLabelsCommand` says which of them asks, a value already there is refused with `LABEL.KEPT`, and what a script writes counts as its flow's. What a flow or a step found for a key that has another value is a **Found label**, which `LabelFoundService` keeps in the `task_label_found` table until a person changes that label or keeps the one there. `LabelWatchService` tells who watches that some labels changed. In an organisation, each change waits in `task_label_outbox` or `known_label_name_outbox` for `TaskLabelOutboxService` and `LabelNameOutboxService`, the two sync outboxes of `LabelService.syncOutboxes`, and `LabelService.receive` takes in what a pull brings, except the keys and the names still waiting (ADR-0319). The **Found label**s and the labels of Personal stay on this device.

## Language

**Label**:
What a person writes on a task to say what it was for: a key and its value, such as `client=Acme`, or a key alone, such as `internal`. No label is required, and a client or a project is a label like any other.
_Avoid_: tag, category, attribute

**Key**:
What a label is about, the part before its `=`, in lower case, which a task has at most once. It is not the **Label name**, what a label is called now for everyone.
_Avoid_: name, field, dimension

**Value**:
What a label says for its key, on one line and as it was typed. Two values that differ only by their case are the same label.
_Avoid_: content, option

**Label set**:
All the labels of one task, with one value at most for each key, which belong to the organisation of the task and move with it.
_Avoid_: label list, metadata

**Origin**:
Who wrote a label: a person by hand, a flow, a step or an agent.
_Avoid_: source, provenance

**Found label**:
The value a flow or a step of it found for a key that already has another one on the task, shown beside it until a person takes it or keeps the current label.
_Avoid_: conflict, proposed label

**Used label**:
A label at least one task of Personal, or of an organisation, carries, with how many tasks carry it. Its spelling is the one most of them use.
_Avoid_: known label, suggestion, label catalog

**Label name**:
What one label is called now for the whole organisation, or that it is hidden there, without any change to the labels its tasks carry. Two labels with the same name now are merged: they show and count as one.
_Avoid_: alias, redirect, label rename

**Label names**:
All the label names of one organisation, or of Personal, which only its owner and its admins change.
_Avoid_: dictionary, vocabulary

**Undo**:
Putting back the label names one rename, merge or hide changed, exactly as they were. A name changed again since stays as it is.
_Avoid_: revert, rollback
