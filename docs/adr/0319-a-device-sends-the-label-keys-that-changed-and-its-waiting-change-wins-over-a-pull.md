---
status: accepted
---

# 0319 — A device sends the label keys that changed, and its waiting change wins over a pull

The server takes and hands out labels ([ADR-0299](0299-the-server-keeps-the-labels-beside-the-task-and-hands-them-out-with-it.md)). This record says how a device sends its own and takes in the others.

**The outbox holds keys, not label sets.** `task_label_outbox` has one row per key changed on a task, with the member who changed it, so one mutation carries only what that member touched, and a removal, which leaves no label behind, is still told. A label name goes through `known_label_name_outbox`, one row per name. Both follow the contract of [ADR-0118](0118-every-upload-phase-sends-through-one-outbox-contract.md), in two phases just after the tasks.

**It keeps queueing while the session is ended, until a Leave.** The other outboxes stop there and upload again what changed since, read from the rows. A removed label has no row to read. So these two have nothing to upload, and what was changed signed out leaves from the queue once the member is back.

**A pull replaces the labels of a task, except the keys that wait.** What waits is about to be the last to arrive, so showing the older value meanwhile would make a label blink. A page is written in one transaction. The labels of my tasks that are on another device are kept too: a cost of that task is grouped by them. A task on its way from one organisation to another ignores what the first still says of it.

**A task goes before its labels.** The labels of a task whose own change still waits are held back, since the server refuses a label without its task.

**A label a flow, a step or an agent filled never wins over another.** The server keeps the one it has and still hands the task out again (ADR-0318), so the device takes it in. Which fills were sent is only remembered until that answer, in memory: an app stopped in between shows the label kept, without what was found.

**A refusal gives back what the server holds.** The change is dropped and the organisation is pulled again from the start: the server sends no row for a write it refused, and the refused value would otherwise stay on this device alone.

**A server that does not name the `labels` feature is sent nothing.** What waits is held and goes up once the server is updated. The migration that creates the outboxes queues the labels every organisation joined already has, and sets the cursor back to zero, so an updated app reads again what an older one skipped.

The trade-off: a refusal costs a whole pull. It is rare, since the app already refuses what a role does not allow.

Set aside: sending the whole set of a task, where two devices that change two keys would lose one; a tombstone per removed label, kept for ever for a row nobody reads.
