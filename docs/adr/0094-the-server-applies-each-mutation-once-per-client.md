---
status: accepted
---

# 0094 — The server applies each mutation once per client

[ADR-0039](0039-the-server-numbers-synced-changes-per-organisation.md) gave the server the numbering of synced changes and each machine an outbox. A network can drop the answer to a push the server already applied, so the app sends it again; this ADR fixes how the server tells a new mutation from one it has seen, and what it writes for each.

The app keeps a write the server refused and may send it again under a new number, since [ADR-0323](0323-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md).

**A client is an outbox, minted by the app and bound to a member.** The app mints a `clientId` (a UUID) once per outbox and sends it with every push. The server keeps one `sync_client` row per `clientId`, bound to the member who pushed first; another member's push on that client is refused (`SYNC.CLIENT_NOT_YOURS`, 403). A client is not a session: signing in again creates a session, and the outbox, with its numbers, must survive it.

**Mutations are numbered from 1, consecutively, per client.** The server keeps the last number it handled for each client. A number at or below it was seen and is answered as it was the first time, without writing anything again. The next number is applied. Any other number is a gap, and the whole request is refused (`SYNC.MUTATION_OUT_OF_ORDER`, 409) with the last number the server handled, in the error's `data`, so the app resends from there. Each mutation is its own transaction, which locks the client's row first, then the row it writes, then the organisation's counter, always in that order; two pushes of one batch write it once.

**A refusal is acknowledged and kept, and the batch moves on.** A mutation the server will not apply (an unknown name, arguments its schema refuses, a row another member owns, a parent that does not exist) is still counted: the client's number moves past it, and its code is kept in `sync_refused_mutation`, so a replay answers the same refusal. The refusal is decided, counted and kept in the same transaction that holds the client's row, so a mutation and its replay always answer the same refusal. One bad mutation cannot block the outbox behind it. An unknown name is refused alone, so an app newer than the server does not stop.

**A mutation saves a whole aggregate.** The mutations are `task.save`, `commentThread.save` and `comment.save`; each carries the whole row its author wrote, and the server upserts it. The author is the only writer of a row and the last write the server applies wins (ADR-0039), so no mutation needs a field-by-field merge. The server writes `org_id`, `owner` and `sync_seq` itself; `visibility` and the dates come from the author and are validated. The ownership check is part of the write: the upsert updates a row only where its `owner` and `org_id` are the pusher's, never rewrites either, and a write that changes no row is refused `SYNC.NOT_OWNER` with nothing written, so two members pushing the same new id at once cannot take it from each other.

**A parent is found only if the pusher may see it.** A thread needs its task, a comment its thread, else the mutation is refused `SYNC.PARENT_NOT_FOUND`. A parent another member owns with visibility `private` counts as not found, so no member attaches to what they cannot read; a soft-deleted parent still counts, so the tombstones of its children can still flow. On Postgres, `comment_thread.task_id` references `task` and `comment.thread_id` references `comment_thread`, with no `ON DELETE`, since rows are only soft-deleted; no foreign key is put on `owner`, because removing a member deletes its `auth_user` row and the rows it wrote must stay.

**A pull serves what the puller may see, from one snapshot.** The server returns the rows numbered after the client's cursor that the puller owns or that have visibility `organization`; the rows it filters out still move the cursor past them, so a page of hidden rows never blocks the next one. Each page is read in one `repeatable read`, read-only transaction, so the rows and the organisation's reached number come from the same snapshot. The wire is bounded: at most 100 mutations per push, at most 1,000 rows per pulled page, and an 8 MiB request body. A page also stops before its labels, comments, anchors and automation texts pass 4 MiB, always with one row at least: the server first finds the numbers and the sizes of the next changes over every table, cuts that list, then reads only the rows it kept. It then answers `more`, with the last number it gives as the cursor, as for a page full of rows, so an app needs no change.

**The 409 carries its number in `data`.** The server's `exceptionMiddleware` now carries the metadata an exception declares public as the error's `data`; `SYNC.MUTATION_OUT_OF_ORDER` declares `lastMutationId` so.

**The organisation's id is minted by the server.** The server mints a UUIDv7 once, at its first start, keeps it in `server_setting`, and serves it as `organization.id` in `account.me`, an optional field so an older server stays compatible ([ADR-0007](0007-the-app-and-the-server-stay-compatible-until-a-floor-says-otherwise.md)). Every row the server writes carries it as `org_id`.

**`sync_seq` is 0 on a row never numbered.** The column is `bigint not null default 0` on the server's synced tables, so a row written without the sync, as the host's repositories do in their Postgres tests, reads as never numbered rather than failing.

Set aside: counting by session (`auth_session`), which a new sign-in would reset; refusing the whole batch on one bad mutation, which would block the outbox for good; one mutation per changed field, which needs a merge the single-writer rule makes useless.

[ADR-0128](0128-only-the-owner-of-a-task-writes-its-documents.md) replaces, for `document.save`, the section on parents: a document's task must be the pusher's own.
