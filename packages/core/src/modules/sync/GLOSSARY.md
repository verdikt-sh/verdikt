# Sync

Sync is how this device shares its tasks, documents and comments with the organisation it joined: the organisation it is attached to, the **Write identity** its writes go under, and how that sharing goes.

`SyncSessionService` puts every question of the sync module to the `server` module, one organisation at a time: it lists the organisations this device holds a connection to and the one the screen shows, and answers the **Write identity** of each connection's organisation and member, or the **Local identity** for **Personal**. A push, a pull or a document put names the organisation it is for, and comes back `detached` without reaching the server when that organisation's connection no longer belongs to the member it was written as; a pull for an organisation with no connection brings nothing. `SyncEngineService` attaches this device to the **Sync organisation** each time the `server` module publishes `ServerStateChangedEvent` or `ServerCheckedEvent`, and when the host starts: it opens, through `SyncOutboxesService`, the **Outbox**es of the task, comment and shareable document modules, and sets the **Write identity**, writing nothing under it, since each row already carries its organisation (ADR-0183), then publishes `SyncOrganisationAttachedEvent`, and from then on `SyncService.isAttached` says that organisation is attached; an organisation no longer connected first keeps the instant its next **First upload** starts from, then has its outboxes closed, keeping what waits and the row (ADR-0096), and is detached last, so a detach cut short is finished at the next start, unless it is **Leaving**; its runner first lets the push in flight end, so one session of an organisation never sends beside the next. Then it sends the **First upload** and drains the three **Outbox**es, sending, counting and forgetting only the writes of the member it is attached as and leaving another member's where they are, then the **Resolution entries** of the comment module, which record no member and go up whichever member wrote them (ADR-0233), as **Mutation**s through `SyncSessionService.push`, which `ServerService.pushMutations` carries, again at each `TaskSavedEvent`, `CommentThreadSavedEvent` and `DocumentSavedEvent`, and when a retry is due; each page holds at most 100 **Mutation**s and 4 MiB, a write too large for any page, one the server refuses and one it cannot save stay in their **Outbox** as **Unsent write**s, which `SyncUnsentService` keeps with their reason and the time of their next try, and the others go past them: `SyncIsolateService` halves a push that fails until it holds the write at fault; once three writes in a row failed, the sends try one write at a time until one passes; `SyncRetryService` holds the sends and the pulls apart, each with its own wait, which doubles up to five minutes and ends at a `WakeSyncCommand` or a `RetryUnsentCommand`, or once the server saves again (ADR-0323); `SyncUnsentListService` answers the page the ones to show, each with the time of its next try and described by the `UnsentSubjectPort` of its kind (`SYNCED_KINDS` holds what the engine needs to know of each kind), a write whose missing parent is itself shown counted inside it, and beside them the documents **Held back** for their size, which `ShareableDocumentService.tooLarge` gives with their size and the limit, one that only the server finds too large leaving the list when the app restarts; it counts those rows and, apart, the writes that only wait, for the organisation the screen shows, and one number for each other one; and `SyncRefusalService` logs as an error each task, task activity, comment thread, comment or **Document row** refused as another member's and tells them to the page in one notice per run, through `SyncService.watchRefusalNotices`, naming their task when they all belong to one and counting them otherwise, a notice the page has not read yet taking in those of the next runs, while a **Resolution entry** refused so keeps its own rule (ADR-0104, ADR-0232); a **Mutation** the server says it had already handled, under a number that carried another write too, is sent once more under a new number: before each push `SyncPushService` keeps in the **Sync organisation** row a digest of what each **Unanswered number** carries, so a lost answer, a restart or a push still being applied after this device gave up on it never makes one write pass for another; one it says it had already handled under a number that carried no other is believed only when the **Change**s past the **Cursor** hold that row with its date or a later one, and is sent once more otherwise, since a device whose database came back from a backup gives out again numbers the server has seen (ADR-0097); a refusal of such a write is told only when the second answer refuses it too; a push or a pull the server refuses as busy is held for the `Retry-After` it named at least, two minutes at most (ADR-0323). Beside the sends, and whatever they gave, `SyncReceiveService` keeps one **Poke** socket open through `SyncSessionService.watch`, which `ServerService.watchPokes` carries, and pulls the **Change**s past its **Cursor** through `SyncSessionService.pull` and `ServerService.pullChanges`, page after page while the server says there is more: `SyncPullService` splits each page by owner: the task rows of its own member go through `TaskService.applyRemote`, the task and document rows of other members through `TeamService.applyRemote`, which keeps them as **Member tasks**, and every thread and comment through `CommentService.applyRemote`, which keeps those of other members apart; a row whose **Outbox** entry still waits and the echo of its own writes are left alone, no **Outbox** entry is written and the server's time is kept, and then the **Cursor** moves. A page that brings a **Member task** back into the **Sync window** makes the pass end with one **Replay** (ADR-0104). Once a day at most, a pass of an attached organisation first has `TeamService.passed` prune the **Member tasks** whose archive left the **Sync window**, and `CommentService` forget their threads; a prune that fails is logged and holds nothing back. A **Poke** past the **Cursor** makes it pull, and so does each socket it opens; a socket closed as signed out makes `ServerService.check()` run once, whose `ServerCheckedEvent` opens a new one, and a socket closed as lost, as is one that heard neither a ping nor a **Poke** for 75 s, starts a series of checks 2, 5, 15, 30 and 60 s apart, then every two minutes, or later when a busy answer names a longer `Retry-After`, which ends only once a socket is open and heard the server (ADR-0119, ADR-0323). `WakeSyncCommand`, which the desktop sends when the device wakes from sleep and the page when the network comes back, closes the socket it presumes dead and checks the server. It refreshes the sync status when a run starts, when it ends and at each **Poke**, and stops before the database closes when the host shuts down. `SyncProgressService` reads how far the engine got, what waits, whether any **Outbox** holds a write other than the **Unsent write**s the page shows, and whether the **Cursor** reached the highest number the server announced, in a **Poke**, a push answer or a pull page, for the sync status (ADR-0125). `SyncStatusService` computes the sync status from the facts `SyncSessionService.status()` answers, again each time the `server` module publishes `ServerStateChangedEvent` or `ServerCheckedEvent`, each time the documents an organisation holds back for their size change (`DocumentHeldBackEvent`) and each time the screen shows another organisation, and streams it, with the organisation it is of, to the page through `SyncService.watchStatus` (ADR-0095), one read at a time with at most one more waiting, with a count that grows at each pull that brought rows of its member or changed a comment thread, and each time a picked-up task follows its member task on `PickedUpTaskChangedEvent` (ADR-0145), for the page to read its tasks and comments again. `DisconnectCommand` runs the **Leave** of one organisation through `SyncLeaveService`, without waiting for the server (ADR-0095): it marks its **Sync organisation** rows **Leaving**, has `ServerService.disconnect(orgId)` drop its session, stops that organisation's runner and **Poke** socket and closes its **Outbox**es, has the task, comment, shareable document, label and team modules each `leaveOrganisation`, which gives my tasks, their labels, my comments and my documents of it back to Personal under the **Local identity**, deletes what waited in its **Outbox**es and takes what the other members shared off the device, then deletes its rows, shows Personal when it showed that organisation, and publishes `OrganisationLeftEvent`, on which the conversation upload module deletes what it kept for it (ADR-0183). At start, `SyncEngineService` has `SyncLeaveService.resume` finish the **Leave** of each **Leaving** organisation before it runs any runner, or, during an **Unreadable session**, before the first run once the session can be read, since forgetting one session the keychain cannot read would forget them all; a session the user opened to that organisation meanwhile is kept, and attached afresh once the **Leave** is done. While the session is an **Unreadable session**, no organisation is listed and the engine neither attaches nor detaches: a pull, a list or a read of documents answers unreachable, and `SyncSessionService` reads the session again 5 s later, then at twice the delay each time up to 5 min, until it reads it, whose `ServerStateChangedEvent` runs the engine, or the device signs out (ADR-0172). `GetSyncAnnouncementQuery` answers the **Announcement**, which `SyncAnnouncementService` computes on demand, in the host. `SyncOutboxesService` is the ordered registry of the outboxes the task, comment, shareable document, task activity and automation modules hand out through `syncOutboxes()`, one per upload phase, each answering the `SyncOutbox` contract: it opens and closes them, counts the totals of the first upload and what waits, in every **Outbox** (ADR-0323). Before each push the engine carries the content of the rows of the shareable document module's **Outbox** (**Carry**), through `SyncDocumentCarryService` and `SyncSessionService.putDocument`: a row whose file changed since its scan is left out and its task scanned again, a row whose content the server refuses becomes an **Unsent write**, or is **Held back** when the server does not keep its kind or its size, and a server out of reach holds the push back; and the first upload ends with the three **Document phases** (ADR-0100). `SyncPullService` leaves the `document` rows of its own member aside: on this device a document is its file. A **Restore from the server** is how those rows come back as files: `SyncService.putBackDocuments`, which the `documents` step of a restore calls, has `SyncRestoreService` list the task's documents, keep those the `document` module says belong to the task, read only those missing from the disk, skip a content the `document` module does not accept as the one listed, and have the `worktree` module write the rest without overwriting anything, skipping a file the disk refuses; a task in **Personal**, a server out of reach or an error answers nothing and never fails the restore (ADR-0102).

`SyncWithdrawalService` runs once as the host starts, once every unfinished **Leave** is over: it writes the **Withdrawal** of every flow conversation a version before wrote in an organisation, my replies in the **Member threads** on it included, drops what still waited of it in the **Outbox**es, then has the task module give it back to Personal; `SyncWithdrawalOutboxService` puts the withdrawals kept in front of each **Outbox**, under the same push and the same acknowledgement, and reads them from the database only while its organisation has one; `SyncPullService` skips a flow conversation it pulls and the threads on it, so the echo of a **Withdrawal** deletes nothing here. A **Withdrawal** acknowledged stays, marked sent, and is queued again by a **Resend** (ADR-0324); a **Leave** deletes them all, since it sends nothing more (ADR-0259).

`MoveTaskToPersonalCommand` runs the **Return** of one task through `SyncReturnService`, without waiting for the server (ADR-0286): `SyncReturnedTaskService` keeps it in the `returned_task` table, then the task, its comments and its documents go back to Personal in that order, each with its **Withdrawal**, and the engine is woken. The row then says the server's copies of the conversations of the task are still to be deleted, and `ReturnEndedEvent` tells the conversation upload module, which reads those rows through `SyncService.tasksWithCopiesToDelete` and answers through `markCopiesDeleted` (ADR-0267). `SyncLeaveService.resume` ends at start each one a cut left halfway, before any **Follow**; one whose task folder disappeared meanwhile is undone instead, since the server may hold the only copy of its documents. `SyncMoveService` takes the same turn, one per task, and first ends a **Return** left halfway. `SyncPullService` skips every thread on a task that has one and is not in the organisation again, and takes a pulled deletion of a task of its member as a **Return** made on another copy of this database; what is only on the server comes back first, and until it can, the task stays in its organisation and `resume` tries again (ADR-0357). A **Leave** waits for a **Return** under way, then deletes the rows of its organisation.

The labels of the tasks and the label names go up in the two phases after the tasks, and come back through `LabelService.receive`; a label the server fails to save waits as an **Unsent write** and holds nothing back, while one it refuses is dropped and the server is asked for everything again, so the page shows what the others see (ADR-0323, ADR-0319). The automations of its member go up from their **Outbox**, which goes on queueing while the session is ended (ADR-0338), and come back through `AutomationService.receive`, before the **Cursor** moves; those of other members never reach this device (ADR-0293). A **Leave** gives them back to Personal with the rest, through `AutomationService.leaveOrganisation`.

A pull names this device's **Client** and the last **Epoch** it saw, and the answer says where the server stands. `SyncRollbackService` judges that answer, and a push the server finds out of order, before anything of it is used: `ServerRollbackDomainService` asks each clue of `ROLLBACK_CLUES`, one file each, whether it betrays a **Server rollback**. `SyncResendService` then runs the **Resend**: it queues every row through the `requeue` of each **Outbox**, waits for a pull from 0, during which `SyncSettleService` takes out of the **Outbox**es what the server holds at the same date or later (a document only when later, since its content may be missing), and ends once nothing is left to send. A **Resend** that would follow another too soon is owed, and waits (ADR-0324).

`SyncDocumentService` lists and reads the documents the organisation's server holds of a task, for a restore that puts them back and for an archived task that shows them without keeping them (ADR-0291).

## Language

**Sync status**:
How the sync goes right now: solo, uploading, syncing (a write waits or a pull has not caught up yet, or a **Resend** is owed), synced (every **Outbox** holds nothing but the **Unsent write**s the page shows, and this device pulled up to what the server announced), offline (the server is unreachable, or the session is an **Unreadable session**) or paused (the versions differ, the server's **Sharing pause**); beside it, whether the live updates are on, that is whether the socket that brings each **Poke** hears the server.
_Avoid_: sync state, connection status, server status

**First upload**:
The tasks of one organisation this device holds, with their comments and documents, sent each time it attaches to that organisation: those of the member it attaches as, every one not deleted the first time, then those changed since it last detached, that instant included, or all of them, deletions included, while no first upload has finished. **Personal** work is never part of it, and a task moved into an organisation goes up through its **Outbox** (ADR-0183).
_Avoid_: initial sync, migration, import

**Mutation**:
One write of a row this device keeps in sync, such as a task, a comment, a **Document row**, a label or an automation, as the organisation's server receives it.
_Avoid_: operation, event

**Unanswered number**:
A number this device gave a **Mutation** in a **Push** and has not yet heard the server reach, kept with a digest of that **Mutation**, or with none once it carried several.
_Avoid_: pending mutation, in-flight mutation

**Announcement**:
The counts of the tasks, documents and comments this device holds, which the host computes on demand for `sync.announcement` (ADR-0095).
_Avoid_: preview, summary, sync estimate

**Sync organisation**:
The organisation and member this device shares with, the **Client** it speaks as, and how far it got; it outlasts a session that ended, for the next connection to the same organisation (ADR-0096), but not a **Leave** (ADR-0183).
_Avoid_: sync account, sync target, remote

**Follow**:
The threads, comments and documents of a task written under the organisation and owner of their task once it moved to an organisation, and queued in that organisation's **Outbox**: `SyncMoveService` has them follow right after a **Move to an organisation**, which `MoveTaskToOrganisationCommand` asks of the sync module, and again for every task at each start, so a move cut halfway ends then; a row already under its task's organisation is left alone (ADR-0183).
_Avoid_: relabel, restamp

**Leave**:
Removing from this device what it held for one organisation whose session ended: my tasks, their labels, my comments, documents and automations of it go back to **Personal**, and what waited for its server and what its other members shared are deleted (ADR-0183). It is refused while a **Moved item** is only on that server, unless the member leaves it behind (ADR-0357).
_Avoid_: wipe, cleanup

**Withdrawal**:
The deletion of a task taken back, or of a flow conversation already sent, its comments, documents and activity included, kept on this device until the organisation's server acknowledged it, then in case that server goes back in time (ADR-0259, ADR-0286, ADR-0324).
_Avoid_: takeback, recall, purge

**Return**:
Taking a task of mine back from an organisation to **Personal**, on this device first, then on the server through a **Withdrawal** and the deletion of its copies of my conversations of that task (ADR-0267, ADR-0286). It is refused like a **Leave** while a **Moved item** of the task is only there (ADR-0357).
_Avoid_: unshare, move back

**Leaving**:
A **Sync organisation** whose **Leave** has started and not finished, which is never attached again (ADR-0183).
_Avoid_: departing, half-left

**Outbox**:
The writes this device made while attached to an organisation, and for a label or an automation until a **Leave**, that its server has not received yet, each the write of the member who owns its row, except a **Resolution entry**, which names no member; a session sends only the writes of the member it is attached as (ADR-0096, ADR-0233, ADR-0319, ADR-0338).
_Avoid_: queue, pending changes, change log

**Refusal**:
A **Mutation** of this device's **Outbox** that the organisation's server would not apply, such as a write it holds to be another member's: it becomes an **Unsent write**, and one refused as another member's is logged as an error and told to the page (ADR-0232, ADR-0323).
_Avoid_: rejection, conflict

**Unsent write**:
A write the organisation's server refused or could not save, kept on this device with its reason until the server takes it or nothing needs it any more (ADR-0323).
_Avoid_: failed write, stuck write, dead letter, sync error

**Overtaken**:
An **Unsent write** the server refused, whose row the organisation changed since: the newer version is on the device, the refused one is kept aside to copy, and nothing sends it again (ADR-0323).
_Avoid_: stale, superseded

**Trouble**:
The state of an organisation's server once three writes in a row failed, until one passes (ADR-0323).
_Avoid_: outage, degraded, server down

**Server rollback**:
An organisation's server that came back at an older state than one this device had seen, as after its restore from a backup (ADR-0324).
_Avoid_: server reset, time travel

**Epoch**:
A stretch of the organisation's server's life on its database, as the server names it in a pull; this device keeps the last one it saw, with the number reached then (ADR-0324).
_Avoid_: generation, boot, term

**Resend**:
Everything this device holds for an organisation, deletions included, sent once more after a **Server rollback**, except what that server still holds (ADR-0324).
_Avoid_: recovery, second upload

**Client**:
The id this device speaks to an organisation's server as, minted once per **Sync organisation** and kept while the row lasts.
_Avoid_: device, installation, session

**Cursor**:
How far in the organisation's changes this device has pulled.
_Avoid_: offset, watermark, version

**Push**:
One page of **Mutation**s this device sends to the organisation's server, which answers which of them it applied.
_Avoid_: flush, submit

**Change**:
A row of a synced table as the organisation's server last wrote it, which a pull brings past the **Cursor**.
_Avoid_: diff, delta, record

**Poke**:
The signal the organisation's server sends over an open socket when its changes moved past a sequence number; it carries no data.
_Avoid_: notification, ping

**Carry**:
The step that puts the content of the rows of an **Outbox** on the server before the engine pushes them.
_Avoid_: upload, attach, preload

**Document phases**:
The three phases of the **First upload** that send documents: the documents of the tasks a page shows, then every Markdown document, then every HTML document; the progress counts the last two.
_Avoid_: document pass, document lane

**Restore from the server**:
The documents of a task the organisation's server holds that a restore writes onto a disk that lacks them, never over a file that is there.
_Avoid_: download, pull documents, re-sync

**Replay**:
The one pull from a **Cursor** of 0 that brings back the rows skipped while a **Member task** was out of the **Sync window** (ADR-0104).
_Avoid_: resync, rewind, full pull
