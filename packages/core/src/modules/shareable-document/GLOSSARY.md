# Shareable document

While this device is attached to an organisation, this module keeps a **Document row** for each document a task shares, in the host's synced `document` table with its outbox, and a **Document file registry** beside it, in the `document_outbox`, `document_outbox_target` and `document_file` tables it owns (ADR-0100). It knows a task's documents only through what the `document` module's `DocumentService` gives it: the extensions of the document list, the tasks a viewer of the document list keeps watched, and every rescan and turn of a task folder, through a handler it registers with `DocumentService.onTaskFolderSignal` (ADR-0122). `ShareableDocumentService` is what the sync, export and team modules call. `DocumentSourceService` names the files a task shares: every file named in its task folder, whatever its kind (ADR-0191); `ShareableDocumentService.countShareable` counts them for the **Announcement**, or the names of the kept copy of an archived task, and `ShareableDocumentService.shareableFiles`, `keptShareableFiles`, `read` and `readKept` hand them and their bytes to the export. `ShareableContentService` holds the two rules a scan and a restore from the server both follow: which paths are documents of a task, and which bytes are a document's content, text for a Markdown or HTML file, and with their fingerprint; `ShareableDocumentService.restorable` and `ShareableDocumentService.accepts` hand them to the sync module.

`DocumentScanService` is one more handler of the task folder signals: each signal of a task runs a **Scan** of it, which publishes `DocumentSavedEvent` when it wrote a row, and does nothing for a task in **Personal** or a task picked up from another member (`TaskService.isPickedUp`), whose documents never go up (ADR-0133). On Connect, the sync engine asks for the **Inventory** before its first upload. `ShareableDocumentService.syncOutboxes` hands it six outboxes that answer the `SyncOutbox` contract of `libs/sync`, one per kind of the first upload, in its order: the documents of the tasks on screen, which also holds the queue of the `document` outbox, then the Markdown, HTML, image, PDF and other files, which upload only; each reads at most 20 rows a page, and only the deletions and the rows the **Document settings** keep. They give the sync only the **Sendable documents**, which `SendableDocumentsService` picks from what the device storage answers: a scan goes on writing and queuing the rows of the others, the first upload queues those it passes over, and they go once they are sendable (ADR-0355). `ShareableDocumentService.read` gives the bytes of a document for an upload, and acknowledging rows on any of the outboxes scans again the tasks of the rows the server took, so a file rewritten during an upload is not missed. The scans of one task, whether a signal, an upload or the **Inventory** asks for them, run one after another, so two never write a row for the same file. A **Scan** reads only the files whose stamp moved, writes a **Document row** for each new content, under the organisation and owner its task has when the row is saved, whoever is signed in (ADR-0128, ADR-0183): `DocumentOwnerService` saves a **Scan**, follows a moved task and leaves an organisation one after the other, so a task that changes organisation while its files are read never keeps a row under the former one, soft-deletes the rows of the files gone, and brings a row back when its path returns; a task folder that is still there but empty deletes all its rows, while a folder or a worktree that is gone writes nothing. The **Inventory** writes the rows the first upload sends without queuing them, and counts them. `ShareableDocumentService.refuse` marks a file whose content the server refuses as refused in the **Document file registry**, so it is tried again only once it changes; the **Inventory** marks so the documents the first upload leaves out for their size; `ShareableDocumentService.tooLarge` names the documents of my live tasks **Held back** for their size, from the registry alone, with no limit for one only the server finds too large, which is remembered in memory and so forgotten when the app restarts; `DocumentHeldBackEvent` names an organisation whose documents **Held back** for their size changed, once per **Scan**, and once for all the scans that new **Document settings** start; dropping rows on any of the outboxes forgets the stamps of the rows a push refused, so the next **Scan** of their task queues them again. The sync engine hands `ShareableDocumentService.follow` the **Document settings** of each organisation at each run; `DocumentSettingsService` holds them in memory, and the legacy ones until the first run. A **Scan** refuses, without reading it, a file the settings do not keep, by kind or by size, so the file is **Held back**; when the settings change, the scans forget the refused stamps of the organisation's tasks and scan them again, so a file now kept goes up and one no longer kept is not sent again. `DocumentSharingQuery` lists the files of a task that are **Held back**, with the reason and the size limit, for the page; a personal task, a picked-up one, or an organisation whose settings are not known yet lists none. For the team **Board**, `ShareableDocumentService.updatedAts` gives, for each of some tasks, when each of its live **Document row**s was last written, but for the prompt that is a command alone, which the document list leaves out too (`DocumentService.isCommandAlone`).

## Language

**Document**:
A file named in its task folder, of any kind, that a task shares, which this module knows by its **Document row**.
_Avoid_: artifact, attachment

**Shareable document**:
A document of a live task of mine, not a picked-up one, whose path the shared refusal list accepts.
_Avoid_: synced file, uploadable document

**Document row**:
The synced record of one document of a task, one per task and path, with the fingerprint and size of its last content.
_Avoid_: document record, blob row

**Document file registry**:
What this device remembers of each file it scanned, outside the synced table: its stamp, its modification time and size, and whether it was taken or refused, so a file that did not move is never read again.
_Avoid_: file cache, file index

**Document settings**:
The kinds of document and the size limit the organisation's server keeps, as its [Document settings](../../../../../apps/server/src/documents/GLOSSARY.md) say, which it announces with the session; they decide what a **Scan** sends.
_Avoid_: upload policy, sharing rules

**Sendable document**:
A **Document row** that may go to its organisation's server now, by the organisation's rules, the member's choices and the room left there.
_Avoid_: allowed document, shared document

**Held back**:
Said of a file of a shared task that the **Document settings** do not keep, by its kind or its size: the page marks it "Not shared", and the sync never sends it. One held back for its size is also listed with what is not sent, since a person can make it smaller; one held back for its kind is a rule, and is not.
_Avoid_: excluded, blocked, unsynced

**Scan**:
One pass over the files a task shares that brings its **Document row**s in line with them.
_Avoid_: sync, crawl, walk

**Inventory**:
The **Scan** of every shareable task at each attach of an organisation, which counts the documents its first upload sends.
_Avoid_: initial scan, index
