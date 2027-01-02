# Task activity

What a task is doing right now, in one line per task: the run of its last flow, where that run is in its steps, and how many of its sessions are working, need input, failed or are unread. `TaskActivityRecorderService` reacts to `TaskSavedEvent`, `TaskRunChangedEvent`, `FlowStepStartedEvent`, `FlowRunChangedEvent`, `ToolQuestionOpenedEvent` and `ToolQuestionClosedEvent`, works the **Task activity** out through `TaskActivityDomainService`, and keeps it at most once every three seconds per task, the first change at once and the last one after the pause (`ACTIVITY_THROTTLE_MS`), one record of a task after the other. That pause limits what is written here and sent to the server, never what this device shows: the tasks that change within it are read together, at most once every fifty milliseconds (`ACTIVITY_SHOWN_MS`), and announced without being kept. A single loop records the tasks that wait, a hundred at a time (`TASKS_PER_BATCH`), each batch read together and kept in one write, and lets the host serve the page between two batches; a batch that fails is recorded again task by task, so one task that cannot be kept never costs the others. When the host starts, every task that has a session waits to be recorded, behind the tasks that change meanwhile, and a host that stops ends the loop after the batch under way. It publishes one `TaskActivityChangedEvent` per batch, and per such reading, for the tasks whose board card shows something new, and one `TaskActivitySavedEvent` per organisation when the shared part of some changed, which wakes its sync. `TaskActivityAggregate` holds the shared part, with the organisation, owner and visibility of its task, and `TaskActivityRepository` keeps one row of it per task in `task_activity`, its personal tasks included, and queues it in the same transaction; once the task is deleted, its row is marked deleted and queued too; while the task belongs to an organisation whose server takes the activity of tasks (the `task-activity` feature), `TaskActivityOutboxService` hands that row to the sync as an **Activity entry**, through the `SyncOutbox` contract of `libs/sync`, only to a session of the member who owns it (ADR-0233). `TaskActivityOwnerService` writes one batch at a time and reads the organisation of its tasks in the same turn, and a leave waits for that turn, so no row stays under an organisation that was left. A pull applies the rows of the other members through `TaskActivityService.applyRemote` into `member_task_activity`, a **Member activity** per task; leaving the organisation forgets both its **Activity entries** and its **Member activities**. `TaskActivityService.ofTasks` and `ofMemberTasks` give the team **Board** the activity of each card. **Unread** stays the viewer's own: a **Member activity** never carries one, and the run of another member's personal flow (the Flow module's **Personal flow**) shows without its name nor its step.

A running run reads as suspended while a **Tool question** of one of its steps is open (ADR-0297).

## Language

**Task activity**:
What a task is doing now: its **Flow line**, how many sessions it has, and how many of them are working, need input, failed or are unread.
_Avoid_: task status, task state, progress

**Flow line**:
The task's last **Flow run** as the board shows it, with the **Step** it has reached, and whether it, or the child run its current step plays, waits or is paused. The other members of the organisation read a paused run as waiting: what is shared does not say it is paused.
_Avoid_: run summary, workflow line

**Activity entry**:
The **Task activity** of one task of an organisation that this device has yet to send to that organisation's server.
_Avoid_: activity mutation, pending activity

**Member activity**:
The last **Task activity** another member's device sent for one of their tasks, kept on this device without its unread count.
_Avoid_: remote activity, their activity

**Unread**:
The sessions of a task that carry an **Unread mark** for the user of this device.
_Avoid_: unseen, new
