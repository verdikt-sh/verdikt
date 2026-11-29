---
status: accepted
---

# 0128 — Only the owner of a task writes its documents

[ADR-0094](0094-the-server-applies-each-mutation-once-per-client.md) finds a parent when the pusher may see it: their own, or one another member shares with the organisation. That rule suits a thread, which any member opens on a task they read, but not a document: a `document.save` from one member on another member's shared task was applied, and only the app kept a member from sending one. The server is the one guard every client goes through, so it now holds that rule itself. This replaces, for `document.save`, the section of ADR-0094 on parents, which stays accepted for threads and comments.

**A document's task must be the pusher's own.** Each mutation's parent says who may attach to it: its owner, or any member who reads it. `document.save` attaches as the owner; `commentThread.save`, `comment.save` and `commentThread.resolve` as a reader, since the threads of a task are shared by every member who reads it ([ADR-0105](0105-every-member-reads-the-member-directory-and-resolves-a-thread-they-see.md)). A document whose task the pusher cannot see is still refused `SYNC.PARENT_NOT_FOUND`, so the parent check never tells a member that a private task exists; one whose task another member shares with the organisation is refused `SYNC.NOT_OWNER`, with nothing written, and is kept and replayed like any refusal (ADR-0094). A soft-deleted task of the pusher's own still counts, so the tombstones of its documents can flow.

**`task.save` already holds the rule.** Its upsert updates a row only where the owner is the pusher's, and refuses any other write `SYNC.NOT_OWNER` (ADR-0094). Nothing changes there.

A document row a member wrote on another member's task before this rule, which no app sent since the app already kept members from it, can no longer be deleted by its writer through the sync; none is known, and none is cleaned.

Set aside: refusing every child of another member's task, threads included, which would end the shared conversations on a document; a new refusal code, which an older app would not know, when `SYNC.NOT_OWNER` already says what happened.
