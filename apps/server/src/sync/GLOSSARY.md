# Server sync

How the organisation's server receives the writes of each device and hands them to the others: it applies each **Mutation** once per **Client**, numbers every row it keeps as a **Change**, and sends a **Poke** to the signed-in apps when changes arrive. `PushMutationsCommandHandler` applies a batch of mutations for the organisation `AccountsService` names (ADR-0094); `PullChangesQueryHandler` answers the changes after a cursor, in pages bounded by their rows and their size (ADR-0342); `PokeGateway` keeps a WebSocket per signed-in app and pokes it when the change feed says the organisation moved (ADR-0093). A `document.save` of a live row is refused while the server does not hold its content (ADR-0100), and one on a task another member owns is refused (ADR-0128).
A `task.label` changes the **Labels** of a task key by key, from its owner or a member with the permission `label:manage`, and the task is numbered again and pulled with all of them; a `labelName.save` keeps a **Label name**, under the same permission. The deletion of a task deletes its labels in the same transaction (ADR-0299).
`StoredContentService` registers the documents and the comments with the server storage, and prunes them by writing **Tombstones** that reach every device as changes; a write on a pruned row is accepted and stays a tombstone, and only a new content brings a document back (ADR-0194). `DocumentBlobsService` then erases each content nothing names any more. A content the last live document that had it loses by a new save or a deletion becomes a **Replaced document**, a leftover of the storage erased seven days later, never while a live document has it (ADR-0354).
`DirectoryChangedEventHandler` moves the **Directory number** and pokes the organisation when a member renames themself (ADR-0134), and `StorageChangedEventHandler` the **Storage number** when a **Storage alert** of the server storage opens, closes or fills further, when the deletion that follows a change of policy ends, when an hourly measure finds that a size changed, and when a **Send rule** of the server sending changes.

An automation is private to the member who wrote it: a pull gives its row to that member alone, never to an admin, and an `automation.save` on another member's is refused (ADR-0293).

`SyncEpochService` opens an **Epoch** at each start, right after the migrations and before a push can be accepted, and tells a pull that says which **Epoch** its app saw whether this server continues it: it does when it knows that **Epoch** and the next one started at the number the app saw or later (ADR-0324).

## Language

**Mutation**:
One write of a row a member keeps in sync, such as a task, its labels, a comment, a document row, a label name or an automation, as the organisation's server receives it.
_Avoid_: operation, command, write

**Client**:
The id a device speaks to this server as, under which its mutations are numbered.
_Avoid_: device, session, installation

**Change**:
A row of a synced table as this server last wrote it, ordered by the organisation's sequence, which a pull hands out after a cursor.
_Avoid_: diff, delta, record

**Tombstone**:
A change that says a row is deleted, with nothing left of what a member wrote in a comment or a thread.
_Avoid_: deletion marker, soft delete

**Replaced document**:
A content no live document has any more, kept in the blob store for seven days, so that a database restored from a recent backup still finds it. No app reads it.
_Avoid_: old version, orphan blob, history

**Epoch**:
A stretch of this server's life on its database, opened at each start at the number its changes had reached (ADR-0324).
_Avoid_: generation, boot, term

**Label**:
A **Key**, with or without a **Value**, that a task carries, such as `client=Acme` or `urgent`, as the [label module](../../../../packages/core/src/modules/label/GLOSSARY.md) of the app defines them. `LabelWriting` checks only how they are written, apart from `@repo/sdk/label`, which says what a person may type: the server takes longer ones and the keys kept for Verdikt, so a later app needs no update of the server (ADR-0299).
_Avoid_: tag, category, attribute

**Label name**:
What one label is called for the whole organisation, or that it is hidden there, without any change to the labels the tasks carry.
_Avoid_: key, alias, label rename

**Poke**:
A message with no data that tells a signed-in app the organisation has new changes to pull.
_Avoid_: push, notification, ping

**Directory number**:
A number that moves each time a member renames themself, so an app knows to read the member directory again.
_Avoid_: directory version, rename counter

**Storage number**:
A number that moves each time a storage alert changes, a prune that followed a policy change ends, an hourly measure finds that the size of a stored kind changed, or a send rule changes, so an app knows to read how the storage stands and what to send again.
_Avoid_: alert version, storage counter
