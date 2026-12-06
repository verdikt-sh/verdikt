---
status: accepted
---

# 0122 — The shared line of documents is its own module

The `document` module held two lines that share little. One reads a task's documents for this Mac: the document list, the outside documents, the reader and the worktree file list. The other shares them with the organisation: the **Document row**s of the synced `document` table, their outbox, the **Document file registry**, the **Scan** and the **Inventory** ([ADR-0100](0100-a-document-goes-up-as-a-synced-row-and-a-blob-named-by-its-hash.md)), the three upload outboxes ([ADR-0118](0118-every-upload-phase-sends-through-one-outbox-contract.md)), and the files the export and the announcement count. `DocumentService` answered both, so the sync, the export and the team board reached the reader's module for a row, and a change to the sharing rules meant reading the whole module.

**The shared line moves to a `shareable-document` module of the core.** `CoreShareableDocumentModule` owns the `document` aggregate, its repository, `DocumentSavedEvent`, `ShareableDocumentDomainService` and the scan, outbox, source, file registry and facts services; `ShareableDocumentService` is what the sync, export and team modules call for the rows, the outboxes, the shareable files and their bytes. The `document` module keeps the list, the outside documents, the reader, the watch of the task folder and the archive's reading.

**The new module depends on `document` through three members of `DocumentService`, and `document` imports nothing of it.** `extensions` gives the extensions of the document list, `watchedTaskIds` the tasks a viewer of the list keeps watched, and `onTaskFolderSignal` registers the scan as one more handler of the task folder signals, before the host starts, so a rescan still awaits the scan as it did.

**The tables change owner without a migration.** The `document`, `document_outbox`, `document_outbox_target` and `document_file` tables are claimed by `shareable-document/database/shareable-document.tables.ts`. The `outside_document` table, which stayed the document module's, was dropped since (ADR-0167). The tables live in `packages/db`, so nothing on the disk moves, and the name of the synced table and of its mutation, `document.save`, stay as the server knows them.

Set aside: keeping one module with two services, which leaves the sync, export and team modules importing the reader's module and both lines claiming tables in one place; having the document module call the shareable line on each signal, which turns the dependency the other way and makes the reader know the sync; naming it `shared-document`, which reads as the team's **Shared folder**; renaming the `document` table, which needs a migration and a new server contract.
