---
status: accepted
---

# 0103 — The solo export is a zip the host streams to Downloads

A user who works solo keeps their only copy of their work on this Mac. "Export a copy", in the menu at the foot of the sidebar and in Settings, gives them a copy they can keep anywhere, which the host writes and the page only asks for.

**A business module of the core.** The `export` module reads the tasks from `TaskService`, live then archived, the documents of each from `ShareableDocumentService`, the same list the sync sends, and the comment threads of each from `CommentService`. Its domain services name a folder per task by a readable slug of its title, `-2` and `-3` on a clash (one rule for folders, files and the zip itself), lays the task folder's documents flat and keeps the path of an added one, and writes `manifest.json` (version 1) last at the root: each task's details, its documents with their size and SHA-256, its threads with the comments they still show. No id, no absolute path, no server, no token goes in. An archived task, or a live one whose worktree folder is gone, has its documents read from the copy the archive kept, filtered by the same rule, and the export only reads that copy, never writes to it; a task with neither comes with its details and comments only. A thread on a document the export did not write names no file.

**A zip written by `yazl`, behind a port.** `ArchiveWriterPort` opens an archive by name, takes one entry at a time and resolves each once the zip has taken it, so the host holds about one document at a time, and the output is a stream piped to the file: an export never sits whole in memory. `yazl` is loaded on the first export, not when the host starts, writes ZIP64 when it must and always marks names as UTF-8. The tests read the archive back with `yauzl`, and an in-memory writer serves the tests that need no disk, one contract spec running against both.

**Into Downloads, never over a file.** The writer resolves `~/Downloads` from the user's home, writes a `.partial` file there, then links it under `verdikt-export-<YYYY-MM-DD>.zip`, or `-2`, `-3` when that name is taken, so it never replaces a file the user has; an aborted export leaves nothing behind. The page gets the file's name and the path it shows, and "Show in Finder", "Show in folder" off macOS, sends that name back: the host accepts only a name of that pattern, finds it in Downloads and reveals it through the `open-in` module's `OpenInService`, so the page never hands the host a path.

Set aside: a zip writer of our own on `node:zlib`, a binary format to prove for the user's only backup, which the port leaves room to swap in; `fflate` and `client-zip`, which break past 65,535 entries; `archiver`, nine dependencies and open memory bugs; asking the main process for the Downloads folder, a message more for a folder the home gives.
