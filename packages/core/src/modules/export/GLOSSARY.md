# Export

The export writes a copy of the user's work on this device into one zip in `~/Downloads`, named after the local day and never written over a file already there, which takes `-2`, `-3` and so on instead (`ExportNameDomainService` owns the names). It holds an export folder per task, live or archived, with the documents the sync would send, read from the worktree or, once the worktree is gone, from the copy the archive kept, and the manifest at the root, written last, without any id or absolute path. `ExportWorkCommand` runs it through `ExportService.run`, which reads the tasks from `TaskService`, their documents from `ShareableDocumentService` and their comment threads from `CommentService`, names the folders and files and writes the manifest with `ExportManifestDomainService`, a file right in a task folder taking its bare name, as `WorktreeService.taskFolderFileOf` tells, and streams the zip through `ArchiveWriterPort`, taking one entry at a time and leaving nothing in Downloads when aborted. `RevealExportCommand` shows an export still in Downloads selected in Finder, through `OpenInService.reveal` (ADR-0103).

## Language

**Export**:
The zip of the user's tasks, documents and comments that the user keeps, written to Downloads.
_Avoid_: backup, dump, snapshot

**Export folder**:
The folder of an export that holds one task's documents, named by a readable slug of the task's title.
_Avoid_: task directory, slug folder

**Manifest**:
The list at the root of an export of each task's details, documents and comment threads.
_Avoid_: index, metadata file

**Archive writer**:
The port through which an export is written as a zip.
_Avoid_: zipper, archiver
