---
status: accepted
---

# 0165 — Each task belongs to one organisation

A member may belong to several organisations, each behind its own server, and keep working on the same device for all of them. A task, its comments and its documents must reach the organisation they were written for, and only that one, even while the screen shows another.

**Each task belongs to one organisation, or to none.** A task row carries the `org_id` of the organisation it belongs to, or `null` for a Personal task, and the `owner` it is written under. A comment and a shareable document take both from their task through `TaskService.ownerOf`, never from what the screen shows, so a row written for a task of Northwind goes to Northwind while the screen shows Contoso.

**The server module keeps one session per organisation.** `ServerService` holds a registry of sessions keyed by organisation id, kept in the keychain as one `server-sessions` secret; the single `server-session` secret of an older version is read once, rewritten under its organisation and forgotten. Connecting to an organisation already connected replaces its session alone; a known origin that answers for another organisation is refused, and an ended session of one organisation never ends another's. `ServerService.connections()` lists every connection; the screen picks the one the `currentOrganisation` preference names.

**One sync runner per organisation.** The sync engine runs a runner for each attached organisation, with its own client, counter, cursor and poke socket, so an organisation out of reach never stops the others. A poke for an organisation this device does not hold is ignored. This partly replaces ADR-0096 at "at most one row is attached at a time": `sync_organisation` may hold several attached rows, one per organisation, and the unique index that held one is dropped.

**The outbox follows the row's organisation.** Each writing module keeps its outbox labelled by organisation (ADR-0096), and now keeps one open target per attached organisation: an entry goes to the outbox of its row's `org_id`, a Personal row goes to none, and closing one organisation leaves the others open.

**A row is written under the identity of its task's organisation.** `PreferenceService.writeIdentity(at, orgId)` answers the identity of that organisation while it is attached, and the local identity for a Personal task or an organisation not attached. The identities of the attached organisations are kept by the preference module, attached and detached by the sync engine per organisation, so no module reads another's tables.

**The screen shows one space at a time.** A space is Personal or one connected organisation. The `currentOrganisation` preference names the space shown, `null` for Personal; the sidebar footer and ⌘K switch it, and the sidebar, the board, ⌘K and the unread dot read only the tasks of that space. A new task belongs to the space shown. This partly replaces ADR-0033 where it spoke of a single connection: the host keeps one session per organisation, and the page never assumes there is at most one.

**Personal is the space of the tasks that belong to no organisation.** It is always there, connected or not, and never goes up to a server. It replaces solo mode: there is no sync mode any more, since a device may share some tasks and keep others, so `GetSyncModeQuery` is gone and the page asks whether the shown space is an organisation.

**A Personal task can move to an organisation, never back.** `MoveTaskToOrganisationCommand` takes a Personal task of mine, not picked up, to an organisation connected, and keeps its id. The task is written under the identity of that organisation and queued in its outbox alone; `TaskMovedToOrganisationEvent` has the comment and shareable document modules relabel the threads, comments and documents of the task and queue them too, and has the conversation upload module send the task's conversations to that organisation. Moving a task out of an organisation, or between two, is refused: what the others saw cannot be taken back.

**A conversation copy follows its task.** A conversation of a Personal task is never sent to any server; that of an organisation's task goes to that organisation's server only, and once a Personal task moves, its conversations go up to its new organisation.

**Attaching no longer restamps.** Since a row carries its organisation from the moment it is written, attaching an organisation writes nothing under its identity: what was Personal stays Personal. This partly replaces ADR-0096 at "Attaching restamps", and `SyncOutbox.restamp` is gone. The first upload of an organisation sends only the rows that already belong to it: every task of it not deleted at the first attach, then those changed since it last detached.

**Connecting announces nothing.** Since connecting shares nothing already on the device, the Connect form and the Join screen no longer show the announcement: this partly replaces ADR-0095 at "The announcement fixes what shareable means" for what those screens show, while `sync.announcement` stays in the host.

**Disconnect gives my tasks back to Personal, and takes the organisation off this device.** `SyncLeaveService.disconnect(orgId)` is a durable leave, each step of which may run again with the same result:

1. It marks every `sync_organisation` row of the organisation as leaving, with `leaving_at`, and detaches it. A save of the engine never clears `leaving_at`, and a leaving row is never attached again nor shown as attached.
2. It forgets the session, so `ServerService.connections()` stops listing the organisation at once, then stops its runner and poke socket, closes its outboxes and drops its write identity.
3. My tasks, comments and documents of it go back to Personal, under the local identity with `org_id` null, and what still waited in its outboxes is deleted, never sent. A task of another member I picked up is turned off and forgotten, while its worktree stays on disk. The tasks, documents, comments and document copies of the other members leave the device, with their files under `shared-documents/<orgId>/`.
4. It deletes the rows of the organisation, and sets `currentOrganisation` to Personal when it showed that organisation.
5. It publishes `OrganisationLeftEvent`: the conversation upload module deletes the uploads of the organisation, and the organisation plugin module deletes its clone under `organisation-plugins/<orgId>/`.

A leave the app did not finish, because it quit or a step failed, is taken up again at the next start, before any runner runs. At start too, the conversation upload and organisation plugin modules delete what belongs to no connection, which also catches an event lost when the app quit after step 4. The other organisations are left alone throughout. This partly replaces ADR-0096 at "Disconnect … keeps their entries and the row", and ADR-0162 where it put the clone under `organisation-plugins/<owner>/<name>`: each organisation keeps its clone under its own id.

Set aside: one device per organisation, which the member does not want; a single runner that switches organisation, which would stall every other organisation while one is out of reach; writing under the identity of the organisation the screen shows, which would send a task's rows to the wrong organisation; showing every organisation's tasks at once, which mixes what each team sees; moving a task back to Personal, which cannot take back what the others saw.
