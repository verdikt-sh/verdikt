---
status: accepted
---

# 0278 — A document has one row, and its versions come from the runs and variants that wrote it

The artifacts of the variants were listed nowhere until the choice, then once per variant: `summary.md`, `variants/careful/summary.md`, and `summary-2.md` after a second run. A person read one document and saw three files, with nothing that said which one the worktree holds. It changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0225](0225-a-task-document-may-sit-one-level-down-under-variants-slug.md), where a separate list of variant artifacts beside the documents was set aside: the answer of the document list now carries them, and they are read, commented and deleted through the same reader.
- [ADR-0269](0269-keep-merges-the-documents-of-the-task-and-the-winner-leaves-its-artifacts.md), where a document already at the place of the kept artifact always takes a number: one an earlier choice left there goes back under the variant it came from.
- [ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md), where the artifacts of a variant not kept go to `variants/<slug>/`: from the second run on the folder names its run.
- [ADR-0275](0275-a-variant-not-kept-stays-readable-and-its-conversation-turns-off-at-the-choice.md), where the folder of a variant stays whole until the archive: a person may now delete one of its documents.

**A document is named by its file name, and its files are its versions.** The document at the top of the task folder is the version in the worktree. A file under `variants/<slug>/`, and a file still in a variant folder of `.verdikt/runs/`, is the version of that variant and that run. Every surface builds its rows with one function, so the task page, the right panel, the add menu and the file search show the same rows. A tab, its header and a row name the document only; the versions are a menu of the header.

**One read gives them all.** The document list answers with the documents and the variant documents of the task, each with its fingerprint when another file has its name, and the same stream pushes both. Once the choice is made, a file left in a variant folder counts only when it holds the content of one the task folder has, or has an open comment: a flow that keeps nothing of the others offers nothing of them. A screen asks nothing more per row, per variant or per run.

**Versions with the same content are told as one, unless one has an open comment.** A comment is about the version it was written on, so that version stays apart, whatever its text. A file too large to be fingerprinted is never told as one with another.

**The folder of a variant not kept names its run from the second run on: `variants/<slug>@r2/`.** The first run keeps `variants/<slug>/`. An app or a server from before accepts both names, so what counts as a task document does not change and neither does the server contract. When a keep finds at the place of its artifact the document an earlier choice left, unchanged since the start, that document moves under the folder of the variant and the run it came from. A document nobody can trace still takes a number.

**The comments follow the document when a keep moves it.** The threads this device opened on the kept variant's artifact go to the document it becomes, those of the document it replaces go aside with that document, and those of a variant not kept go to the copy filed for it. Only the path of a thread changes, never its anchor.

**Deleting a document deletes one version.** The files that hold the content on screen go, and the other versions stay. What a variant wrote is left on disk when the document was edited since, because the person never saw that text go. A version of a choice still waiting cannot be deleted, since the choice reads it.

Consequences: a thread another member opened keeps its path, because only its owner may write it on the server. It stays with the name, and turns outdated when the text it quotes left with the version set aside.

Rejected: a version number written in the file name, which an agent and git would both read as another document; a table of versions in the database, which would lie as soon as an agent or a person touches the folder; and keeping the numbered copies and guessing their run from their content, which fails once the kept document was edited.
