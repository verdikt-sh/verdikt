---
status: accepted
---

# 0219 — A new flow is written by Claude in a checkout task, or opened empty in the editor

A user who wanted a new flow had to create its YAML by hand, in the right folder, with no help and no way to see the result until the catalogue listed it. [ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md) lets Claude change an existing flow in a checkout task; nothing started a flow from nothing.

**New flow asks Claude for the flow in a checkout task.** The Flows page offers New flow: a name, a place (this repository's `.verdikt/flows/`, or the user's `~/.verdikt/flows/`), a start (empty, or a copy of a flow the repository offers) and what the flow should do. Ask Claude creates a checkout task on the chosen repository, whose first session asks Claude Code to write the file and its scripts there, from the copy when one is picked, and to change nothing else. A personal flow is written by that same session, on the chosen repository's checkout, in the user's folder. The name must be a file name (letters, digits, `.`, `_`, `-`, at most 64 characters) that no flow of that place already holds, project or local draft.

**A new flow is recorded until its first launch.** Verdikt keeps a new flow's id, name, path, request, task and session in the host's `new_flow` table, so the Flows page marks it New and its New-flow screen follows it before the file parses. The record is deleted at the flow's first launch, or when the user discards it; the task stays.

**The New-flow screen follows the file.** It shows the graph read from the file, redrawn each time the catalogue reads it again, with the step Claude is on while the session works, and, once it is done, the catalogue's check of the file: passed with its steps, or failed at its line. A file that does not parse keeps the last graph that did.

**Open an empty file writes an empty file.** Instead of asking Claude, the user may open an empty file in the editor: Verdikt creates the empty YAML at the place and name chosen, records it as a new flow, and opens it in the default editor of the Open in list. It is the one file Verdikt writes itself, and it holds nothing.

**Discard removes what was written.** Discarding a new flow deletes its file, restores from the base what the base holds, deletes the scripts only it runs in the user's folder, and forgets the record.

**This amends [ADR-0164](0164-flows-are-yaml-files-read-from-the-project-and-the-users-folder.md)** in its paragraph "Verdikt only reads flows": Verdikt now creates the empty file of a new flow opened in the editor, and deletes the files of a new flow discarded. ADR-0164 stays accepted for the rest. It extends [ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md): a checkout task is also made to write a new flow, project or personal.

Set aside: stopping the session from the New-flow screen, which needs a way to stop a session from outside it; Ask for a change on a new flow and the graph of changes; testing a step alone; a Settings text for the New flow prompt; running `verdikt flow check`, which comes with its command; the text of the scripts in the step panel.
