---
status: accepted
---

# 0353 — A copy of a member document comes ahead and leaves by the storage choices

[ADR-0111](0111-member-documents-are-kept-as-files-on-this-mac.md) keeps the documents of other members as files, copies every small one in the background and keeps a copy as long as its task is live. In a large organisation that folder only grows, and a document too large to come ahead makes its reader wait. The **Storage choices** of [ADR-0350](0350-each-module-registers-what-it-keeps-and-choices-go-by-scope.md) now say what comes ahead and when it leaves. This ADR replaces, in ADR-0111: the size chosen by the background pass ("The background takes the small ones"), with its rule that a document over 1 MiB is copied only once it is read, since hovering its card or opening its task now copies it too; "woken by the server only" and "never on a timer", since a changed choice also wakes the pass, which lifts a hold on the downloads, and a timer removes; "writes what the server gave as the copy", when the storage is at a limit that stops; and the removal of the copies of an archived task at once. The rest of ADR-0111 stands.

**One pure rule answers for a document.** `DocumentKeepingDomainService` takes the choices of its organisation, the exceptions, the pins and the picked-up tasks, and says whether a document comes ahead, whether it comes on hover, and when its copy leaves. The pass, the warming of a task, the board and the storage screen all ask it, so the date a card shows is the date the copy leaves.

**A copy leaves a number of days after its last opening.** Reading it, asking its path, or hovering or opening its task with the document away counts as an opening; a copy never opened counts from its arrival, and a new version copied ahead moves nothing. An archived task gives its copies its own end, and the earliest of the two wins. A pinned document, or one of a member or a repository always kept, has no end. A picked-up task ignores the days, since its locked copies are read from those files. The copies already there at the upgrade count as opened that day, so nothing leaves on the first one.

**What left does not come back alone.** Without a memory, the next pass would download again what the last one removed. A released document is a row, by its id, that the pass skips until someone opens the document or warms its task. The rows of the task stay on the device whatever happens to the files, so the board and the search never lose a line.

**Hovering warms a task, opening it takes the rest.** Both run through one service: a task is warmed once however many ask, the smallest document first, two at a time, after any document being read, and before the background pass. Hovering another task ends the first warming at the documents under way. Hovering obeys the choice that turns it off and the exceptions; opening does not, since the person asked for the task.

**The board carries the state of the documents.** Each card holds the count of its documents, the bytes away, whether some are loading, when the first one leaves and whether all are pinned. It is computed for a batch of cards with one read of the copies, and changes go through the journal of the board, gathered every 300 ms, so a card never asks for itself and a download never sends the board once per file. A change of the copies has an origin of its own, which wakes neither the pass nor the locked copies.

**One rule says when a copy leaves.** `DocumentKeepingDomainService` alone decides it, for the removal and for the preview of a new choice, which asks the kind with `leavingUnder`: an exception names a member by its id, never by a name two people may share, and the days without opening do not concern a picked-up task.

**A pin names a document or a task.** A pin of the kind `member-documents` holds the id of a document, or `task:` and the id of a task. "Always keep" on a task writes the second, so a document added later is kept as well; letting go removes both the pin of the task and those of its documents. only `MemberDocumentRulesService` and the guard of the removals read the two forms, once for a batch. Each listed item says whether it is kept, and the removals of the device storage follow it, since they cannot tell a task's pin or a repository's remote from the item.

**A limit that stops, stops the keeping, not the reading.** When the storage limit is reached and the choice is to stop, a document opens and is not kept, and the downloads ahead end their pass.

**What cannot be read moves nothing.** With choices that cannot be read, no document comes ahead, none leaves.

The trade-off: a timer now runs each hour to let copies leave on a device that receives nothing; it never downloads. The pins of an archived task end with its **Sync window**, 30 days after the archive, since its rows leave then. The router of the host gives no abort signal to a procedure that answers once, so a page that stops hovering cannot cancel; the next hover does.

Set aside: deciding the end of each copy when it is written, which every changed choice would have to rewrite; evicting the oldest copies first at the limit inside this module, which belongs to the removals of the device storage; a state asked by each card, which a board of thousands of cards cannot afford.
