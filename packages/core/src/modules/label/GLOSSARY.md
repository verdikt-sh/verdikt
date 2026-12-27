# Label

What the work of a task was for, in the person's own words: a client, a project, a budget, or anything else. `LabelSetAggregate` holds the labels of one task and refuses one its grammar does not accept; the grammar is `@repo/sdk/label`, pure, which the core, the host and the UI share. `LabelSetRepository` keeps them in the `task_label` table of the host's database, one row per label. `LabelEditService` changes them, one change after the other for one task: its owner may, and so may an owner or an admin of its organisation while it is attached, never another member, even on a task they picked up, and nobody once its member took it back. `LabelTaskService` asks the task and team modules which organisation and which member a task is of, and whether a picked-up one is still a task of its organisation, and they never ask it anything (ADR-0301): `LabelOwnerService` has a **Label set** follow its task on `TaskMovedToOrganisationEvent` and `TaskReturnedToPersonalEvent`, and looks again at each start for one a stop or a failure left behind, and a **Leave** of the sync module calls `LabelService.leaveOrganisation`. The sync pull calls `LabelService.forgetMemberTasks` for the tasks of other members that were deleted, taken back to Personal among them; a task that only left the **Sync window** keeps its labels, which still count. `LabelReadService` lists the tasks of Personal or of one organisation with their labels, and the **Used label**s there, which `UsedLabelsDomainService` ranks; in Personal it counts them on the tasks it lists, so the labels of another member's task count there only when I picked it up. `LabelWatchService` tells who watches that some labels changed. The labels stay on this device.

## Language

**Label**:
What a person writes on a task to say what it was for: a key and its value, such as `client=Acme`, or a key alone, such as `internal`. No label is required, and a client or a project is a label like any other.
_Avoid_: tag, category, attribute

**Key**:
The name of a label, in lower case, which a task has at most once.
_Avoid_: label name, field, dimension

**Value**:
What a label says for its key, on one line and as it was typed. Two values that differ only by their case are the same label.
_Avoid_: content, option

**Label set**:
All the labels of one task, with one value at most for each key, which belong to the organisation of the task and move with it.
_Avoid_: label list, metadata

**Origin**:
Who wrote a label: a person by hand, a flow, a step or an agent.
_Avoid_: source, provenance

**Used label**:
A label at least one task of Personal, or of an organisation, carries, with how many tasks carry it. Its spelling is the one most of them use.
_Avoid_: known label, suggestion, label catalog
