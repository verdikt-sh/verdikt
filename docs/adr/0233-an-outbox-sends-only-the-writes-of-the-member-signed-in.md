---
status: accepted
---

# 0233 — An outbox sends only the writes of the member signed in

[ADR-0096](0096-each-writing-module-keeps-its-outbox-labelled-by-organisation.md) labels what waits in an outbox by its organisation, and [ADR-0183](0183-each-task-belongs-to-one-organisation.md) keeps one open target per attached organisation, an entry going to the outbox of its row's `org_id`. Neither says whose writes a session sends. The outboxes answered by organisation alone: after member B signed in on a device where member A still had writes waiting in the same organisation, B's session pushed A's writes, the server refused them as another member's, and the engine dropped them, so A's unsent work was lost. This partly replaces ADR-0096 at "What waits stays labelled by the organisation" and ADR-0183 at "The outbox follows the row's organisation", for what a session reads from an outbox.

**An outbox is read for one writer.** `SyncOutbox.waiting`, `outboxPage`, `acknowledge` and `drop` take a `SyncWriter`, the organisation and the member a session is attached as, and `uploadPage` and `uploadCount` a scope that carries the same member. The task, comment thread, comment, document and task activity outboxes keep an entry keyed by its organisation, as before, and answer only the entries whose row that member owns, joined on the `owner` of the row: what is counted, sent, acknowledged and dropped is that member's alone. The first upload sends only that member's rows.

**Another member's writes wait for that member.** Their entries stay queued, neither sent nor dropped, until the same member signs in again on this device, whose session sends them. A Disconnect still deletes what waited in the outboxes of the organisation it leaves (ADR-0183).

**A resolution records no member.** A `commentThread.resolve` entry names no owner, since a member resolves a thread whoever opened it ([ADR-0105](0105-every-member-reads-the-member-directory-and-resolves-a-thread-they-see.md)): the resolution outbox takes the writer and answers every entry of its organisation, sent by whichever member is signed in.

**A pull stays in its organisation.** `TaskService.applyRemote` changes only a task of the organisation pulled, never a Personal task that shares its id.

The contract suite of [ADR-0118](0118-every-upload-phase-sends-through-one-outbox-contract.md) declares of each outbox whether it is scoped to one member, and proves it hands out, counts, acknowledges, drops and uploads only the rows of the member asked for.

Set aside: an outbox entry that copies its row's owner, which a write of the row would have to keep in step; dropping another member's writes at sign-in, which loses work that member never sent; sending them under the session of the member signed in, which the server refuses as another member's.
