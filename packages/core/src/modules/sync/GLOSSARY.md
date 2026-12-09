# Sync

Sync is how this device shares its tasks, documents and comments with the organisation it joined: the organisation it is attached to, the **Write identity** its writes go under, and how that sharing goes.

`GetSyncModeQuery` answers the sync mode, which the page reads to hide what needs a team. `SyncSessionService` answers it, and every question the sync module puts to the `server` module: it reads once per call whether the `server` module holds a session, holds none or cannot read it, and answers organisation and the **Write identity** of the organisation and the member the server named with one, solo and the **Local identity** without. A push names the organisation it is for, and comes back `detached` without reaching the server when the session no longer belongs to it. `SyncEngineService` attaches this device to the **Sync organisation** each time the `server` module publishes `ServerStateChangedEvent` or `ServerCheckedEvent`, and when the host starts: it opens, through `SyncOutboxesService`, the **Outbox**es of the task, comment and shareable document modules, sets the **Write identity** and restamps what was written under another, then publishes `SyncOrganisationAttachedEvent`, and from then on `SyncService.attachedOrganisation` names that organisation; back to solo, it closes the outboxes and detaches, keeping what waits and the row (ADR-0096). Then it sends the **First upload** and drains the three **Outbox**es, then the **Resolution entries** of the comment module, as **Mutation**s through `SyncSessionService.push`, which `ServerService.pushMutations` carries, again at each `TaskSavedEvent`, `CommentThreadSavedEvent` and `DocumentSavedEvent`, never on a timer; each page holds at most 100 **Mutation**s and 4 MiB, a write too large for any page is dropped with a warning, and a push that fails, or whose answer leaves a **Mutation** out, waits for the next of these triggers (ADR-0097); a push or a pull the server refuses as busy runs once more after the `Retry-After` it named, two minutes at most, and a retry refused again waits for the next trigger (ADR-0125). After the drains it keeps one **Poke** socket open through `SyncSessionService.watch`, which `ServerService.watchPokes` carries, and pulls the **Change**s past its **Cursor** through `SyncSessionService.pull` and `ServerService.pullChanges`, page after page while the server says there is more: `SyncPullService` splits each page by owner: the task rows of its own member go through `TaskService.applyRemote`, the task and document rows of other members through `TeamService.applyRemote`, which keeps them as **Member tasks**, and every thread and comment through `CommentService.applyRemote`, which keeps those of other members apart; a row whose **Outbox** entry still waits and the echo of its own writes are left alone, no **Outbox** entry is written and the server's time is kept, and then the **Cursor** moves. A page that brings a **Member task** back into the **Sync window** makes the pass end with one **Replay** (ADR-0104). Once a day at most, a pass of an attached organisation first has `TeamService.passed` prune the **Member tasks** whose archive left the **Sync window**, and `CommentService` forget their threads; a prune that fails is logged and holds nothing back. A **Poke** past the **Cursor** makes it pull, and so does each socket it opens; a socket closed as signed out makes `ServerService.check()` run once, whose `ServerCheckedEvent` opens a new one, and a socket closed as lost, as is one that heard neither a ping nor a **Poke** for 75 s, starts a series of six checks at most, 2, 5, 15, 30 and 60 s apart, or later when a refusal names a longer `Retry-After`, two minutes at most, which ends once a socket is open and heard the server; a socket opened by such a check and closed before it heard a change asks for no check of its own (ADR-0098, ADR-0119). `WakeSyncCommand`, which the desktop sends when the device wakes from sleep and the page when the network comes back, closes the socket it presumes dead and checks the server. It refreshes the sync status when a run starts, when it ends and at each **Poke**, and stops before the database closes when the host shuts down. `SyncProgressService` reads how far the engine got, what waits, whether any of the seven **Outbox**es still holds a write and whether the **Cursor** reached the highest number the server announced, in a **Poke**, a push answer or a pull page, for the sync status (ADR-0125). `SyncStatusService` computes the sync status from the facts `SyncSessionService.status()` answers, again each time the `server` module publishes `ServerStateChangedEvent` or `ServerCheckedEvent`, and streams it to the page through `SyncService.watchStatus` (ADR-0095), with a count that grows at each pull that brought rows of its member or changed a comment thread, and each time a picked-up task follows its member task on `PickedUpTaskChangedEvent` (ADR-0145), for the page to read its tasks and comments again. `DisconnectCommand` takes the app back to solo mode through `ServerService.disconnect()`, without waiting for the server (ADR-0095). While the session is an **Unreadable session**, the sync mode stays organisation and the engine neither attaches nor detaches: a pull, a list or a read of documents answers unreachable, and `SyncSessionService` reads the session again 5 s later, then at twice the delay each time up to 5 min, until it reads it, whose `ServerStateChangedEvent` runs the engine, or the device signs out (ADR-0172). `GetSyncAnnouncementQuery` answers the **Announcement**, which `SyncAnnouncementService` computes on demand, in the host. `SyncOutboxesService` is the ordered registry of the outboxes the task, comment and shareable document modules hand out through `syncOutboxes()`, one per upload phase, each answering the `SyncOutbox` contract: it opens and closes them, restamps them, counts the totals of the first upload and what waits, which counts the tasks, threads and comments only (ADR-0118). Before each push the engine carries the content of the rows of the shareable document module's **Outbox** (**Carry**), through `SyncDocumentCarryService` and `SyncSessionService.putDocument`: a row whose file changed since its scan is left out and its task scanned again, a row whose content the server refuses is left out, counted as sent and marked refused until its file changes, a server out of reach holds the push back, and a row the push refuses is dropped from the outbox and sent again at the next scan of its task; and the first upload ends with the three **Document phases** (ADR-0100). `SyncPullService` leaves the `document` rows of its own member aside: on this device a document is its file. A **Restore from the server** is how those rows come back as files: `SyncService.putBackDocuments`, which the `documents` step of a restore calls, has `SyncRestoreService` list the task's documents, keep those the `document` module says belong to the task, read only those missing from the disk, skip a content the `document` module does not accept as the one listed, and have the `worktree` module write the rest without overwriting anything, skipping a file the disk refuses; solo, a server out of reach or an error answers nothing and never fails the restore (ADR-0102).

## Language

**Sync mode**:
Whether the app runs solo, with no server, or shares its tasks with an organisation through a server.
_Avoid_: connection mode, online mode, team mode

**Sync status**:
How the sync goes right now: solo, uploading, syncing (a write waits or a pull has not caught up yet), synced (every **Outbox** is empty and this device pulled up to what the server announced), offline (the server is unreachable, or the session is an **Unreadable session**) or paused (the versions differ, the server's **Sharing pause**).
_Avoid_: sync state, connection status, server status

**First upload**:
The work a solo app already holds, which the organisation's server receives once the app connects.
_Avoid_: initial sync, migration, import

**Mutation**:
One write of a task, a comment thread, a comment or a **Document row**, as the organisation's server receives it.
_Avoid_: operation, event

**Announcement**:
The counts of the tasks, documents and comments a solo app already holds, as what connecting would share.
_Avoid_: preview, summary, sync estimate

**Sync organisation**:
The organisation and member this device shares with, the **Client** it speaks as, and how far it got; it outlasts Disconnect, for the next connection to the same organisation (ADR-0096).
_Avoid_: sync account, sync target, remote

**Outbox**:
The writes this device made while attached to an organisation that its server has not received yet (ADR-0096).
_Avoid_: queue, pending changes, change log

**Client**:
The id this device speaks to an organisation's server as, minted once per **Sync organisation** and kept across Disconnect.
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
The last three phases of the **First upload**: the documents of the tasks a page shows, then every Markdown document, then every HTML document; the progress counts the last two.
_Avoid_: document pass, document lane

**Restore from the server**:
The documents of a task the organisation's server holds that a restore writes onto a disk that lacks them, never over a file that is there.
_Avoid_: download, pull documents, re-sync

**Replay**:
The one pull from a **Cursor** of 0 that brings back the rows skipped while a **Member task** was out of the **Sync window** (ADR-0104).
_Avoid_: resync, rewind, full pull
