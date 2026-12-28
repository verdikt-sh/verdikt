# Comment

A comment thread is pinned to a passage of a Markdown document of a task, where the user leaves remarks for an agent or for later. `CreateCommentThreadCommand` opens a thread on a passage with its first comment, `ReplyToCommentThreadCommand` adds a comment to it, and `ListCommentThreadsQuery` gives back the threads of one document, found by its task and its path relative to the worktree, with their comments in order, the **Member threads** included while this device is attached to their organisation; a reply is a comment that is not the first of its thread. `EditCommentCommand` and `DeleteCommentCommand` change or remove one comment, and deleting the last comment left in a thread deletes the thread; `ResolveCommentThreadCommand` and `ReopenCommentThreadCommand` close and open a thread for anyone, and doing either twice changes nothing; on a **Member thread** they also write a **Resolution entry**. What the user writes in a **Member thread** on a task of theirs given back to Personal follows the task: it stays on this device, with no **Outbox entry** nor **Resolution entry** (ADR-0259). The Return of a task to Personal takes the **Member threads** on it, and the user's replies in them, off this device (ADR-0286); `HasMemberCommentsQuery` tells beforehand whether the task has any comment another member wrote, or a **Member thread** that still shows, for the page to say so. `CountOpenCommentThreadsQuery` gives, for each document of a task, how many of its threads are open, an outdated one and the **Member threads** included, and leaves out a document with none; a thread whose authors each deleted their own comments is neither listed nor counted, until someone answers in it. A comment anchor holds the quoted text, a few characters before and after it when they were taken, and the kind of unit it sits in: `block` for a paragraph or a heading, `list-item`, `table-cell`, `code` for a code block, or `change` for the diff of a change card; the reader finds the quote again, exactly, inside one unit, and a thread whose quote is found nowhere, or more than once with no context to tell them apart, is outdated (ADR-0085). Only the author of a comment may change or delete it. `CommentThreadAggregate` holds a thread and its comments, and `CommentThreadRepository` keeps both in the host's database, as two synced tables written in one transaction, so a later sync carries each row on its own (ADR-0084). `CommentOwnerService` opens a thread, adds a reply, follows a moved task and leaves an organisation one after the other, so a comment written meanwhile never stays under an organisation its task left (ADR-0183). `CommentService.moveDocument` gives the threads this device opened on a document the path the document moved to, and sends them again; a **Member thread** keeps its path (ADR-0278). `CommentAuthorService` tells who writes: the local identity `PreferenceService` reads or mints once, named by the **Member directory** of the server, or `You` in Personal (ADR-0134); `GetCommentAuthorQuery` hands it to the page. `CommentService` counts the comments not deleted, of the threads not deleted, on the tasks given, for the sync announcement. A deleted comment still shows, emptied, while a later comment of its thread is there, so the replies keep their place; whether it shows, and whether a thread is outdated, are worked out when the thread is read, never kept (ADR-0084). For the team **Board**, `CommentService.openThreadCounts` counts the open threads of each task, the **Member threads** included, and `CommentService.taskOfThread` names the task a thread sits on. For the sync module, `CommentService.syncOutboxes` hands out three outboxes that answer the `SyncOutbox` contract of `libs/sync`: the threads and the comments, each its own share of the **Outbox entries**, and the **Resolution entries**; all three wait for the one **Outbox target**. On a task of mine, a row a pull brings from one organisation never writes over a thread or a comment kept here in Personal or under another organisation, even while it has yet to follow its task to the one pulled; on a task of another member it still does, since a **Disconnect** leaves what I wrote there in Personal. Each pull of an organisation's comments publishes `CommentsPulledEvent` with how far the server's numbers reached, the **Cursor** the page moves to and one **Comment arrival** per comment it brought, which the notification module reads (ADR-0154). `CommentReadService` keeps a **Read mark** per thread, on this device only, apart from the synced rows and never sent; a comment written on this device is never unread, and editing or deleting a comment makes nothing unread: `ListUnreadCommentsQuery` gives each **Followed thread** that holds **Unread comments**, with how many and the first of them; `MarkCommentThreadReadCommand` moves the mark up to a comment, never back; `MarkCommentUnreadCommand` moves it back to just before a comment another member wrote, and does nothing on one of mine; `MarkCommentsReadCommand` marks every followed thread of a task, or of one of its documents, read (ADR-0158).

## Language

**Comment thread**:
A thread of comments on one passage of a Markdown document of a task, in the order they were written, open until someone resolves it.
_Avoid_: discussion, conversation, annotation

**Comment**:
One remark of a comment thread, written by one author.
_Avoid_: note, message

**Comment anchor**:
The passage a comment thread is pinned to.
_Avoid_: selection, range, highlight

**Unit**:
The innermost text block of a Markdown document a comment anchor's quote sits in, which the quote never crosses.
_Avoid_: segment, node, span

**Comment author**:
The person who wrote a comment, shown by their name in the Member directory: the one who writes on this device is `You` in Personal or while the directory lacks them, another member `Unknown` (ADR-0134).
_Avoid_: user, account

**Written with**:
The agent that wrote the words of a comment in the name of its **Comment author**, kept under its own name and shown after theirs, as in `Marie via Claude` (ADR-0314).
_Avoid_: agent author, bot, on behalf of

**Deleted comment**:
A comment its author removed.
_Avoid_: tombstone, removed comment

**Outdated**:
Said of a comment thread whose quoted text is no longer found in the document, or that the reader could not look for: the document could not be parsed, or the reader's worker gave no answer.
_Avoid_: stale, orphaned, broken

**Outbox entry**:
A comment thread or a comment written while this device is attached to an organisation, waiting for its server (ADR-0096).
_Avoid_: pending comment, queued change, mutation

**Outbox target**:
The organisation an **Outbox entry** waits for, while this device is attached to one (ADR-0096).
_Avoid_: sync flag, online switch

**Comment arrival**:
A comment a pull brought to this device, seen as news for the user rather than as a row to apply.
_Avoid_: new comment, incoming comment

**Member thread**:
A comment thread another member of the organisation opened, which this device keeps apart from its own threads (ADR-0104).
_Avoid_: remote thread, shared thread

**Resolution entry**:
The resolution or reopening of a **Member thread** written on this device, one per thread, waiting for the server apart from the **Outbox entries** (ADR-0104).
_Avoid_: pending resolve, resolve mutation

**Read mark**:
The last comment of a comment thread the user has read on this device (ADR-0158).
_Avoid_: read receipt, seen state, cursor

**Unread comment**:
A comment another member wrote in a **Followed thread** after its **Read mark**, and not deleted.
_Avoid_: notification, unseen comment

**Followed thread**:
An open comment thread this device keeps up with: one written on this device, one on a task created on this device, or a **Member thread** this device wrote a comment in.
_Avoid_: watched thread, subscribed thread
