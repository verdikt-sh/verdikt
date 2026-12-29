---
status: accepted
---

# 0341 — A chunk is put between two transactions

The upload of a conversation chunk ran inside the transaction that adds its row, under the lock of its copy. A pool holds ten connections, so ten slow uploads held them all and every other request waited: with thirty slow uploads, a pull took 14.6 seconds.

This partly replaces two decisions, which stay accepted:

- [ADR-0199](0199-one-module-picks-the-blob-store-disk-or-google-cloud-storage.md), in "The calls stay where ADR-0194 put them": the upload of a chunk no longer runs under the lock of its copy. The look-up of a pushed document's blob stays inside its transaction.
- [ADR-0267](0267-a-member-deletes-the-server-s-copies-of-their-conversations-by-task.md), in "A deleted copy never comes back in part": the deletion waits for a copy being opened, no longer for a first chunk being written. And in its trade-off, the gap of a server that stops between writing the first blob and committing its row is closed; the one left is below.

**Check, put, then record.** A first transaction checks the chunk, opens the copy if it is the first one, and reads the version of the copy, which is the `xmin` of its row. The blob is put with no connection held. A second transaction locks the copy, checks the chunk again and adds its row.

**A changed version means the blob may be gone.** Whatever may erase the blob of a chunk still to come, the sweep of an emptied copy, the deletion of a copy or the refusal of another chunk, writes the row of the copy under its lock in the transaction that erases. When the version changed, the second transaction puts the blob again, under the lock.

**A copy that holds no chunk is not trusted on its version alone.** During a rolling deploy ([ADR-0004](0004-postgres-migrations-keep-the-server-answering.md)) a server of the version before may run on the same database, and its sweep erases the folder of a copy that stores nothing without writing the row. So for the first chunk of a copy, and the first after it was emptied, the second transaction asks the store whether the blob is there, and puts it again if it is not. A later chunk waits for the store with a connection held only when the version changed.

**A copy opened keeps its row, even when its first put fails.** An error does not say that the blob did not land: the answer of a bucket can be lost. The row with no chunk names the folder, so the same chunk sent again adopts it, the deletion of the task erases it, and so does the sweep of a prune, which now takes every copy that stores nothing. Such a row is listed to no one and counted nowhere, and takes no room under a limit.

**A chunk refused after its put leaves nothing.** Its blob is erased under the lock, unless a row holds it. A chunk whose copy was deleted meanwhile opens it again, marked as being deleted, then erases it through the deletion of ADR-0267, and is refused as a conflict; a server that stops in between leaves the mark, and the next deletion or prune finishes it.

The trade-off: a chunk takes two transactions, and the first chunk of a copy one more call to the store under the lock, in exchange for a slow store that no longer stops the rest of the server. A copy whose first chunk never comes leaves a row with no chunk until its task is deleted. One gap stays: a blob that lands after its copy was deleted, when the server stopped before the second transaction, is named by no row, and no deletion finds it unless the app sends that chunk again.

Set aside: a larger pool, which only moves the number of slow uploads that stop the server; a version column, which would need a migration and which a server of the version before would not write, where `xmin` changes with each of its writes; deleting the row when the first put fails, which left a blob that no deletion could find.
