# Storage move

How a conversation, or the documents of an archived task, leaves this device once its organisation's server is proven to hold all of it, and how it comes back (ADR-0357). A **Move** and its reasons are words of the [device storage](../device-storage/GLOSSARY.md), which shows them; this module does them. It gives the device storage one source for each kind through `DeviceStorageService.moveWith`.

`MoveChecksDomainService` holds every check of a rule. `StorageMoveStepService` takes one item one step further and ends what a crash cut. `ProvenFilesService` keeps the hash of each file of a **Server proof**. `StorageMovingService` runs them two minutes after a start, then every hour, one item at a time. `ConversationMoveService` and `DocumentMoveService` know how each kind is proved, taken away and brought back. `MovedItemsService` gives each item its turn, so nothing brings back what is being taken away. `ServerKeepingService` says how long the server keeps what it holds and `MovedMarksService` tells the server which copies are the only ones.

## Language

**Movable item**:
One thing that can move: the conversation of one session with its **Side files**, or all the documents kept of one archived task.
_Avoid_: candidate, archive, bundle

**Storage move**:
Where one **Movable item** is on its way: it stays, with the reason, waits for its **Leaving day**, is leaving, or has moved.
_Avoid_: migration, transfer, job

**Move check**:
One condition that must hold for a **Movable item** to leave. The first that does not hold is the reason it stays.
_Avoid_: guard, validation, precondition

**Standing check**:
A **Move check** that needs no reading of the server's copy, asked first because it costs little: archived, not running, not Personal, resumable, sent, reachable, kept long enough.
_Avoid_: quick check, cheap check

**Server proof**:
The server's copy of a **Movable item**, read back and found equal, file by file, to what this device would send today.
_Avoid_: acknowledgement, receipt, checksum

**Leaving day**:
The seventh day after the first **Server proof** of a **Movable item** since it was last refused, on the clock of the server.
_Avoid_: due date, expiry, deadline

**Set aside**:
Out of its place on this device, and not deleted yet.
_Avoid_: trash, quarantine, soft delete

**Moved item**:
A **Movable item** this device let go of, because its copy on the server is proven.
_Avoid_: remote item, cloud item, archived item

**Only on the server**:
Said of a **Moved item** that cannot be read here whole any more. A conversation whose agent still keeps every file of it is not.
_Avoid_: remote only, offloaded

**Lost item**:
A **Moved item** the server says it no longer holds at all.
_Avoid_: missing item, broken item
