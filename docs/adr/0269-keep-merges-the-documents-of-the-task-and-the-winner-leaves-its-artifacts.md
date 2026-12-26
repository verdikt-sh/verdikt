---
status: accepted
---

# 0269 — Keep merges the documents of the task, and the winner leaves its artifacts there

Keep merged the winner's code on the start but replaced the task folder with the winner's copy of it. A judge plays after the variants ended and before the choice, so whatever it wrote there, such as an HTML report, was gone after the click that answered it. It changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md), "Keep applies the winner by a three-way merge", where the winner's task documents come back with it: they are merged too, and its artifacts become task documents.
- [ADR-0225](0225-a-task-document-may-sit-one-level-down-under-variants-slug.md), where a keep copies the artifacts of each variant not kept to `variants/<slug>/`: those of the winner go to the task folder itself. What counts as a task document does not change.

**The documents are merged file by file, on the start folder, in every folder of the task folder.** What only the winner changed is written; what only someone else changed since stays, a deletion too. When both changed one document, the winner's takes the name, since it is the version that was picked, and the other is kept beside it under the first free number, `plan-2.md`. A document is copied to a name of its own and then renamed, and a keep started again finds its work done, so a quit in the middle neither cuts a document nor numbers it twice (ADR-0271). A document that cannot be written fails the keep, which Retry starts again.

**The winner's artifacts are copied to the task folder under their own name, whatever `keep:` says.** `keep:` speaks of the variants not kept. The variant folder is not a place where the task lists its documents, and once the choice is made the winner is no longer one variant among others: `summary.md` of the kept variant is the summary of the task. When a document of that name is already there, the artifact takes the name and that document is kept beside it under the first free number, unless the winner itself wrote it: then the artifact takes the number.

**One read gives all that a variant step produced.** `variant.step` takes the step and answers with the changed files and the artifacts of every variant, and the documents written in the task since the start. The choice card, the Changes tab and the menu of a variant's document read the same answer, so going from one variant to the other waits for nothing, and a variant that produced nothing is offered nowhere but on the card. The lines that differ between the artifacts of two variants are no longer read: opening one, then the other, did the same with less on the screen.

Consequences: a document in any deeper folder of the task folder, such as `reports/`, `charts/` or `variants/<slug>/charts/`, stays on disk and opens from the card, but is not in the task's list, as ADR-0225 says.

Rejected: a text merge of a document both sides changed, which leaves conflict markers in a page nobody asked to resolve; failing the keep on such a document, which blocks the run for a report; leaving the winner's version aside instead of the other one, which would hide what was just picked; and copying the winner's artifacts to `variants/<slug>/` as those of the others, or to both places, which hides the result of the choice under the name of a variant or lists it twice.
