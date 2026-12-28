---
status: accepted
---

# 0118 — Every upload phase sends through one outbox contract

The sync engine sends seven upload phases in order: tasks, threads, comments, resolutions, then the displayed, Markdown and HTML documents (ADR-0097, ADR-0100). Each phase reached its module through a relay of its own in the sync module, and each module answered with methods named its own way: `TaskService.openOutbox`, `CommentService.restamp`, `DocumentService.uploadPage` with a kind. A new synced module meant editing the engine's relays, and nothing proved that two outboxes behaved alike. [ADR-0096](0096-each-writing-module-keeps-its-outbox-labelled-by-organisation.md) keeps each outbox in the module that writes; this ADR fixes how the sync module reaches them.

**One contract, `SyncOutbox`, in `libs/sync`.** An outbox names the mutation it sends and answers `open`, `close`, `waiting`, `uploadPage`, `uploadCount`, `outboxPage`, `acknowledge`, `drop` and `requeue`, the same for every module, and says with `pageMax` how many entries one page of it holds at most. A writing module hands its outboxes out through `syncOutboxes()`, in the order its phases run: the task module one, the comment module three (threads, comments, resolutions), the shareable document module three (displayed, Markdown, HTML). An outbox that has nothing of one kind answers it empty: the resolutions upload nothing, the Markdown and HTML documents queue nothing, since the displayed one drains the whole document queue as it did before.

**One contract suite proves every implementation.** `sync-outbox.spec.ts` runs the same cases on each kind of outbox, the task, thread, comment, resolution, task activity and automation outboxes and the displayed, Markdown and HTML documents, with what each one does declared beside it (queues, writable once closed, uploads, scoped to one member), and a case that an outbox does not do proves what it answers instead, empty or, for one not scoped to a member, the entries of every member. A new outbox joins the suite by one entry.

**One ordered registry in the sync module.** `SyncOutboxesService` concatenates the outboxes of the task, comment and shareable document modules and pairs them with the upload phases, refusing to start when the counts differ. The engine asks it for the outbox of a phase; it opens and closes every outbox and counts the totals of the first upload; `SyncDocumentCarryService` carries the content of a `document.save` row before its push (ADR-0100). The relays are gone.

**What waits is counted as before.** Each outbox answers its own `waiting`, honestly: the resolutions and the document queue count their entries. The count the sync status shows (ADR-0095) stays the tasks, threads and comments waiting, as the user saw it: counting the resolutions and the documents would change the number the Server row shows, which no product decision asked for. The registry keeps that choice in one list of phases, so counting them later is one line.

Set aside: one outbox per module with a kind argument, which keeps the shareable document module's three phases behind a parameter the contract would have to know; counting every outbox in what waits, a change the user sees that no product decision asked for; keeping the relays beside the contract, two ways to reach one outbox.

[ADR-0191](0191-a-document-is-any-file-of-its-task-folder-and-the-server-keeps-the-kinds-its-settings-allow.md) gives the shareable document module six upload phases, one per kind of document after the documents of the tasks on screen.

[ADR-0183](0183-each-task-belongs-to-one-organisation.md) removes `restamp` from the contract. [ADR-0233](0233-an-outbox-sends-only-the-writes-of-the-member-signed-in.md) has `waiting`, `outboxPage`, `acknowledge` and `drop` take the organisation and the member, and every outbox but the resolutions' answer only that member's rows.

[ADR-0323](0323-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md) counts every outbox in what waits, so the page never says everything is sent while a document or a label waits.
