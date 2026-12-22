---
status: accepted
---

# 0225 — A task document may sit one level down, under variants/<slug>/

A task's documents are the files of its task folder only ([ADR-0169](0169-a-tasks-documents-are-the-files-of-its-task-folder-only.md)), any file of it ([ADR-0191](0191-a-document-is-any-file-of-its-task-folder-and-the-server-keeps-the-kinds-its-settings-allow.md)). Keeping one variant of a choose leaves the artifacts of the others, which a person still wants to read and share ([ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md)).

**A task document is a file of the task folder, or a file of one `variants/<slug>/` folder in it.** Keeping a variant copies the artifacts of each variant not kept to `variants/<slug>/`, the slug of its label (ADR-0224). One rule, `isTaskFolderName` in the server contract, says which names count: a direct file, or `variants/<name>/<file>` with a name that is not empty and does not start with a dot. Nothing deeper counts, and no other subfolder. The listing, the watch of the task folder and the scan of shareable documents all use it, so a loser's `variants/terse/plan.md` is listed, refreshed and shared like `plan.md`.

**The watch stays one recursive watch of the task folder.** It takes a depth of two and keeps a change whose path from the folder the rule accepts, instead of a second watch per variant folder.

**This amends ADR-0169 and ADR-0191** where they say a task's documents are the files of its task folder, and only those: a file of one `variants/<slug>/` folder in it is a document too. The rest of both stands, and both stay `accepted`.

Set aside: any depth, which would make a tool's scratch tree under the task folder a pile of documents; a separate list of variant artifacts beside the documents, which would need its own reader, sharing and comments.
