---
status: accepted
---

# 0194 — What the server keeps, and how it deletes

The organization's server stored everything it received and deleted none of it. Its one limit, the cap of conversations of [ADR-0112](0112-conversations-are-copied-to-the-server.md), refused new chunks once reached, so the oldest conversations stayed and the newest were lost. An owner or an admin now sets, in the app, what the server keeps of each kind of data, and the server deletes the rest.

This replaces, in ADR-0112, "The operator caps it, and turns it off" and, in "The server keeps it in its own `conversations` context and gives it to no one", the meaning of `STORE_FULL` and the stop until the next launch. It adds two calls to the port of [ADR-0101](0101-the-server-keeps-blobs-behind-a-blob-store-port-on-disk-first.md). The rest of both stays accepted.

**A policy per kind, in the database.** Each stored kind has a policy: whether it is kept, for how many days, and up to how many bytes. It belongs to the organization and applies to every member. At the first start the server seeds one per kind, kept without limit; `VERDIKT_CONVERSATIONS_MAX_GB` gives the first policy of the conversations, `0` meaning not kept, and changes nothing after that.

**Nothing is deleted by accident.** A policy is confirmed once someone set it in the app. A seeded one never deletes anything at a start or on the hour: a server above its cap when it is updated keeps everything it holds. The app asks the server what a change would delete before it applies it, and the server refuses a change that deletes without being confirmed (`STORAGE.CONFIRMATION_NEEDED`), or that was prepared on a revision that is no longer the current one (`STORAGE.POLICY_CHANGED`), so two admins at once never delete something neither of them saw. What is announced is computed by the query that deletes.

**Setting and deleting are apart.** The command writes the policy and publishes `StoragePolicyChangedEvent`; the deletion runs after the answer, one kind at a time, in small transactions, the oldest first, in the module that owns the kind. One stopped in the middle goes on at the next hour, from what is left.

**The server accepts, does not keep, and never refuses.** A refusal breaks the apps already installed: a document refused is sent at every scan, a batch of frictions or skill uses refused holds the next ones back, and a code they do not know cuts them off the whole organization. So what must not be kept is accepted and thrown away, and what was deleted does not come back when a device sends it again.

- _Conversations_: the chunks and their blobs go, from the start of the copy used the longest ago; the row of the copy stays, with its counters and the number of chunks removed. The next chunk appends as if nothing had happened, and a removed one sent again is answered as stored. Without the row, the app would meet a conflict and send the whole file again. Past an age, a whole copy goes; past a size, chunk by chunk, the copy being received last.
- _Frictions, skill uses and load history_: the rows go. The app has already moved past them.
- _Documents_: their row becomes a tombstone, sent to the devices by the sync, then goes the blob no live row uses. Sent again with the same hash, or with a date no later than the deletion, a document stays deleted; new content brings it back. The device of its author ignores a tombstone of its own documents, so no file of a member moves.
- _Comments_: a whole thread goes, by the date of its last comment, and its tombstones keep neither its text nor its anchor. A thread or a comment sent again, or added under a deleted thread, is accepted and stays deleted.
- A kind that is _not kept_ is deleted whole, then each upload is accepted and thrown away. The server also stops naming the `conversations` feature, as it did for `0`; until the app sees it, its chunks move the counters and write nothing.

**A limit makes room.** A chunk that takes the conversations past their limit is stored, and the oldest are then removed: under a confirmed policy until the organization is back under it, under a seeded one only as much as what arrived. It happens outside the transaction that stored the chunk, so two uploads at the limit never wait for each other. `507 STORE_FULL` now means one thing, that the disk of the server has no room left, and the app tries again at its next check of the server rather than at its next launch.

**The blob store deletes.** `BlobStorePort` gains `delete(key)` and `deletePrefix(prefix)`, for which a key that is not there is not an error. The blobs of a copy go after the commit that removes its chunks: a stop between the two leaves files no row names, which the next pruning finds and erases once the copy is empty.

Set aside: deleting the row of a copy, or refusing what is not kept, for the reasons above; hiding the feature of a kind that is not kept, since the app would hold its arrears and send them all the day it comes back; a limit only the operator sets, since who decides what the organization keeps is its admin, who has no access to the machine.
