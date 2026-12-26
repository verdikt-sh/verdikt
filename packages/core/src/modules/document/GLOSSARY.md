# Document

A document is any file of a task's folder, or of one `variants/<slug>/` folder in it where a keep copies the artifacts of a variant not kept, whose name does not start with a dot, shown in the task view (ADR-0225, ADR-0269); one of them is the initial prompt, left out of the list when it holds only a command, such as `/<flow>`. An **Artifact** of the variant module, a file a variant writes to its own variant folder, becomes a document only once it is copied to the task folder. Its kind comes from its extension, by the one rule of `@repo/server-contract/document-path` (`documentKindOf`). `ListDocumentsQuery` has `WorktreeService` read the head of each document of the task folder and mark the initial prompt, then `DocumentListService` gives each one its kind, and `DocumentListDomainService` its title and excerpt, and puts the list in order: by the time each was written, the most recent first, then by name. The list is read from the folder each time it is asked for, and `DocumentService` keeps it up to date for each viewer of the document list, reading it again whenever the watched task folder changes or a rescan is asked. The module stores nothing: a file of the worktree outside the task folder is never a document, though the reader opens it (ADR-0169). The end of every reply, `SessionReplyEndedEvent`, and each change of a flow run of the task, `TaskRunChangedEvent`, ask a rescan, so a change the watch missed is still listed, and what a script step or a merge step wrote is shared though no reply follows it. The list also gives the **Variant documents** of the task, through `VariantService.variantDocuments`, and `DocumentFingerprintService` the **Fingerprint** of every file that shares its name with another, so a page tells which **Document versions** hold the same content (ADR-0278). `DeleteDocumentCommand` deletes one **Document version** for good, by the paths of its files, then asks a rescan; it deletes nothing and refuses, with `DOCUMENT.NOT_DELETABLE`, when one of them is the initial prompt, a hidden file, a **Variant document** whose choice still waits, or a document of a picked up task, whose folder holds **Locked copies** (ADR-0133), fails with `DOCUMENT.TASK_FOLDER_READ_ONLY` when the disk does not let the task folder be written, which leaves the document listed, and does nothing for a document already gone. When a task is archived, `DocumentService.archivableCount` counts the documents of its list, one per name, or gives no count when the list cannot be read (ADR-0090). The module also serves the whole content of a document, or of any file of the task's worktree the reader opens, through `ReadDocumentQuery`, `ReadWorktreeFileQuery` and `CheckPathsQuery`: `WorktreeService` reads the bytes of a path it has checked stays inside the worktree, and `FileKindDomainService` tells the file kind and the text, to which `FileContentService` adds the fingerprint. `ReadDocumentBytesQuery` gives the bytes of an image or a PDF of the worktree, up to 50 MiB, for the reader to draw; it refuses any other kind with `DOCUMENT.NOT_DRAWN` and a larger file with `DOCUMENT.TOO_LARGE_TO_SHOW` (ADR-0192). The reader shows an **Other file** as code when its content is text, and otherwise as a card that opens it in its default app or shows it in the file manager, as it does for an image or a PDF too large to show. It keeps the worktree file list of a task in memory for the file search, answers it at once and scans it again behind: when it is asked for, when a viewer opens its stream, on a rescan, and when the watched task folder changes, which only happens while a viewer of the document list keeps that folder watched. `TaskFolderSignalService` hands every rescan and folder signal of a task to both lists, every turn off to the document list alone, and both to each handler another module registers through `DocumentService.onTaskFolderSignal`, and is the one place that checks the task is on: a task turned off is neither watched, read, scanned nor sent, except for its worktree file list, which is scanned and sent whether the task is on or off, so its file search finds the same files (ADR-0174). The work an event or a folder signal starts without waiting for it, such as the rescan of a new task, runs through `TaskFolderSignalService.runBehind`, which logs what fails, and the app waits for that work to finish before it closes, so no scan writes to a database already closed; `settled()` resolves once none is left, which a spec awaits instead of a delay. No path outside the worktree and no absolute path crosses the contract (ADR-0069). The `shareable-document` module, which shares these documents with the organisation, reads from this one only through `DocumentService`: which file names the document list keeps (`isDocument`), the tasks a viewer of the document list keeps watched (`watchedTaskIds`), and the signals of a task folder (`onTaskFolderSignal`) (ADR-0122).

## Language

**Document**:
A file that a person or an agent put in a task's folder for the task, hidden files aside, the artifacts of the variants a keep copied there included (ADR-0225, ADR-0269).
_Avoid_: attachment, file

**Document version**:
The content the worktree, one variant of one run, or a run left behind holds under the name of a document (ADR-0278, ADR-0282).
_Avoid_: revision, copy, history

**Variant document**:
A file in a variant folder, not copied to the task folder, that the document list gives beside the documents of the task (ADR-0278).
_Avoid_: draft, candidate

**Document kind**:
Whether a document is Markdown, HTML, an image, a PDF or an other file, told by its extension alone.
_Avoid_: type, format, mime type

**Document title**:
What a document is read by: its first heading for Markdown, the title of an HTML page or else its first heading, or else its file name; an image, a PDF or an other file is read by its file name and has no excerpt. The initial prompt without a heading is read by its first line, like its task.
_Avoid_: name

**Other file**:
A document whose extension names none of the other kinds: neither Markdown, HTML, an image nor a PDF.
_Avoid_: binary, unknown file

**Excerpt**:
The first words of a document after its title, without marks or tags.
_Avoid_: preview, summary, snippet

**Initial prompt**:
The document that holds the prompt a task was created with, or the **Launch note** of the flow it was launched with (ADR-0277).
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

**Fingerprint**:
The SHA-256 of a file's bytes, the same whenever the content is the same.
_Avoid_: hash, checksum, etag
