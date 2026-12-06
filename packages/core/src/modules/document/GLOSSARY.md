# Document

A document is a Markdown or HTML file of a task's folder, shown in the task view; the first is the initial prompt. `ListDocumentsQuery` has `WorktreeService` read the head of each Markdown and HTML file of the task folder and mark the initial prompt, then `DocumentListDomainService` gives each one its kind, title and excerpt, and puts the list in order: the initial prompt first, then by the later of the time it was written and the time it was added, the most recent first, then by name. The list is read from the folder each time it is asked for, and `DocumentService` keeps it up to date for each viewer of the document list, reading it again whenever the watched task folder changes or a rescan is asked. The only thing stored is the outside documents, one row per task and path in the host's `outside_document` table, owned by this module: `OutsideDocumentService` writes them, and the list adds each added document whose file is still there and hands the offers beside it. An offer is born when a session announces with `SessionFileWrittenEvent` that it wrote a Markdown or HTML file of the worktree that the list does not show, and `DismissDocumentOfferCommand` sets it aside for good, so a later write does not bring it back; the end of every reply, `SessionReplyEndedEvent`, asks a rescan, so a change the watch missed is still listed. `AddDocumentCommand` adds a Markdown or HTML file of the worktree by its path relative to the worktree, which `WorktreeService` checks and brings back to its real path, and `RemoveAddedDocumentCommand` undoes it; both refuse an absolute path. `DeleteDocumentCommand` deletes a document of the task folder for good, by its path in the list, then asks a rescan; it refuses, with `DOCUMENT.NOT_DELETABLE`, the initial prompt, an outside document, any other file, and every document of a picked up task, whose folder holds **Locked copies** (ADR-0133), fails with `DOCUMENT.TASK_FOLDER_READ_ONLY` when the disk does not let the task folder be written, which leaves the document listed, and does nothing for a document already gone. When a task is archived, `DocumentService.archivable` counts the documents of its list, or gives no count when the list cannot be read, and names its added documents, which the archive keeps (ADR-0090). The module also serves the whole content of a document, or of any file of the task's worktree the reader opens, through `ReadDocumentQuery`, `ReadWorktreeFileQuery` and `CheckPathsQuery`: `WorktreeService` reads the bytes of a path it has checked stays inside the worktree, and `FileKindDomainService` tells the file kind and the text, to which `FileContentService` adds the fingerprint. It keeps the worktree file list of a task in memory for the file search, answers it at once and scans it again behind: when it is asked for, when a viewer opens its stream, on a rescan, and when the watched task folder changes, which only happens while a viewer of the document list keeps that folder watched. `TaskFolderSignalService` hands every rescan, folder signal and turn of a task to both lists, and to each handler another module registers through `DocumentService.onTaskFolderSignal`, and is the one place that checks the task is on: a task turned off is neither watched, read, scanned nor sent. The work an event or a folder signal starts without waiting for it, such as the rescan of a new task, runs through `TaskFolderSignalService.runBehind`, which logs what fails, and the app waits for that work to finish before it closes, so no scan writes to a database already closed; `settled()` resolves once none is left, which a spec awaits instead of a delay. No path outside the worktree and no absolute path crosses the contract (ADR-0069). The `shareable-document` module, which shares these documents with the organisation, reads from this one only through `DocumentService`: the extensions of the document list (`extensions`), the paths of a task's added documents (`addedPaths`), the tasks a viewer of the document list keeps watched (`watchedTaskIds`), and the signals of a task folder (`onTaskFolderSignal`) (ADR-0122).

## Language

**Document**:
A Markdown or HTML file of a task's folder, which a person or an agent wrote for the task.
_Avoid_: artifact, attachment, file

**Document kind**:
Whether a document is Markdown or HTML, told by its extension.
_Avoid_: type, format, mime type

**Document title**:
What a document is read by: its first heading for Markdown, the title of an HTML page or else its first heading, or else its file name. The initial prompt without a heading is read by its first line, like its task.
_Avoid_: name

**Excerpt**:
The first words of a document after its title, without marks or tags.
_Avoid_: preview, summary, snippet

**Initial prompt**:
The document that holds the prompt a task was created with, always first.
_Avoid_: task file, brief

**File kind**:
Whether a file the reader opens is Markdown, HTML, other text, or something Verdikt does not show, told by its extension and then by its first bytes.
_Avoid_: content type, file type

**Viewer**:
A page that looks at the document list or the worktree file list of a task while it is open; only a viewer of the document list keeps the task folder watched, until it leaves.
_Avoid_: listener, subscriber, watcher

**Rescan**:
A new read of the task folder and of the worktree file list, asked when something may have changed them, which sends each only when it differs.
_Avoid_: refresh, reload, resync

**Outside document**:
A Markdown or HTML file of the worktree, outside the task folder, that a session offered or the user added or dismissed.
_Avoid_: external document, candidate

**Offer**:
An outside document a session wrote that the user has neither added nor dismissed.
_Avoid_: suggestion, proposal

**Added document**:
An outside document the user added: a document of the list, known by its path, which stays where it is.
_Avoid_: pinned file

**Fingerprint**:
The SHA-256 of a file's bytes, the same whenever the content is the same.
_Avoid_: hash, checksum, etag
