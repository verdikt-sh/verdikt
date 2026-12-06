# Shareable document

While this device is attached to an organisation, this module keeps a **Document row** for each document a task shares, in the host's synced `document` table with its outbox, and a **Document file registry** beside it, in the `document_outbox`, `document_outbox_target` and `document_file` tables it owns (ADR-0100). It knows a task's documents only through what the `document` module's `DocumentService` gives it: the extensions of the document list, the paths of a task's added documents, the tasks a viewer of the document list keeps watched, and every rescan and turn of a task folder, through a handler it registers with `DocumentService.onTaskFolderSignal` (ADR-0122). `ShareableDocumentService` is what the sync, export and team modules call. `DocumentSourceService` names the files a task shares: the Markdown and HTML files of its task folder and its added documents, whose paths the shared refusal list accepts; `ShareableDocumentService.countShareable` counts them for the **Announcement**, or the names of the kept copy of an archived task, and `ShareableDocumentService.shareableFiles`, `keptShareableFiles`, `read` and `readKept` hand them and their bytes to the export. `ShareableDocumentDomainService` holds the two rules a scan and a restore from the server both follow: which paths are documents of a task, and which bytes are a document's content, within the size cap of its kind, text, and with their fingerprint; `ShareableDocumentService.restorable` and `ShareableDocumentService.accepts` hand them to the sync module.

`DocumentScanService` is one more handler of the task folder signals: each signal of a task runs a **Scan** of it, which publishes `DocumentSavedEvent` when it wrote a row, and does nothing for a task in **Personal** or a task picked up from another member (`TaskService.isPickedUp`), whose documents never go up (ADR-0133). On Connect, the sync engine asks for the **Inventory** before its first upload. `ShareableDocumentService.syncOutboxes` hands it three outboxes that answer the `SyncOutbox` contract of `libs/sync`, one per kind of the first upload, in its order: the documents of the tasks on screen, which also holds the queue of the `document` outbox, then the Markdown and the HTML documents, which upload only; each reads at most 20 rows a page. `ShareableDocumentService.read` gives the bytes of a document for an upload, and acknowledging rows on any of the three outboxes scans again the tasks of the rows the server took, so a file rewritten during an upload is not missed. The scans of one task, whether a signal, an upload or the **Inventory** asks for them, run one after another, so two never write a row for the same file. A **Scan** reads only the files whose stamp moved, writes a **Document row** for each new content, soft-deletes the rows of the files gone, and brings a row back when its path returns; a task folder that is still there but empty deletes all its rows, while a folder or a worktree that is gone writes nothing. The **Inventory** writes the rows the first upload sends without queuing them, and counts them. `ShareableDocumentService.refuse` marks a file whose content the server refuses as refused in the **Document file registry**, so it is tried again only once it changes; dropping rows on any of the three outboxes forgets the stamps of the rows a push refused, so the next **Scan** of their task queues them again. For the team **Board**, `ShareableDocumentService.updatedAts` gives, for each of some tasks, when each of its live **Document row**s was last written.

## Language

**Document**:
A Markdown or HTML file a task shares, from its task folder or added to it, which this module knows by its **Document row**.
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

**Scan**:
One pass over the files a task shares that brings its **Document row**s in line with them.
_Avoid_: sync, crawl, walk

**Inventory**:
The **Scan** of every shareable task at each attach of an organisation, which counts the documents its first upload sends.
_Avoid_: initial scan, index
