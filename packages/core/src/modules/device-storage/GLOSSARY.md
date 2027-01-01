# Device storage

What Verdikt keeps on this device, what may leave it and what is sent to each organisation (ADR-0350). The module knows no table of another: a module that keeps something registers a **Device kind** through `DeviceStorageService.register`, and `StoredKindsService` measures and lists them; a kind whose items leave by a rule of its own module says which would leave under new choices, with `leavingUnder`. `StorageChoicesService` reads the **Storage choices** of the preference module and changes them one at a time; choices it cannot read remove nothing. `SendingService` answers whether a **Send kind** is sent to an organisation, from the **Send rules** kept in the database, so it answers offline and after a restart; what may leave now also needs those rules read in the current **Reach** of the server. `SendRulesService` reads them again at each **Reach**, at each check and when the **Storage number** moves, and publishes `SendRulesChangedEvent` when they changed or were read for the first time in a **Reach**. A changed choice publishes `StorageChoicesChangedEvent`. `SendingStateService` keeps the **Sending state** of each organisation in the database, publishes `SendingChangedEvent` when what is sent to one changed or may leave again, and reports it to the server (ADR-0355); it forgets the choices made for an organisation when another member signs in there; every module that sends asks `DeviceStorageService.takes`, or `sendsDocuments` with `areSendRulesFresh` for documents, and starts again on that event. `HeldSendingService` counts, from what those modules register, what waits because the server has no room for its **Send kind**. `StorageRemovalService` is the place of what removes (ADR-0352): `RemovalGuardDomainService` says what may leave, `ItemRemovalService` asks it again before each item, `PendingRemovalsService` keeps the **Pending removals**, `RemovalWaitService` counts the running time they wait, `LatestEventsService` says what the log of the session events may delete by its number, `LoadDaysService` how long the load is kept, `RemovalHoldsService` writes a row before the choice it holds back, `CustomRulesService` applies the **Custom rules** to the worktrees the tasks tell of through `DeviceStorageService.tasksWith`, and `StorageUpkeepService` runs all of it two minutes after a start, then every hour, never twice at once. `StorageMovesService` lists what moves, where each **Stored item** is and what a new rule would move, from the sources the storage move module gives (ADR-0357), and brings back what is asked, saying so when some did not come back.

A module gives its kinds in the short form of `registerListed`: light items that name their task, and what removes them. `ListedKindsService` adds what the task module tells (`tasksWith`), derives the sizes by scope, and refuses to remove a **Stored item** of a task in use or one a module says waits to be sent (`holdRemovalWith`). A kind that walks disks or git answers with its last list and refreshes it behind. `StoredItemsService` holds what each kind listed for a minute, so that sorting, grouping and filtering read one listing, and drops it when something it depends on changes. `RuleMatchesService` holds what each pattern of a **Custom rule** matches, with the sizes a **Storage measure** already has, and forgets a worktree a rule removed from; a removal reads the disk again. `LastMeasuresService` keeps each **Storage measure** in the database, so the screen shows it at once after a restart; nothing is measured at the start. A page asks for a measure when it opens, never when it reads the figures again, and `StorageUpkeepService` measures only what a rule or the **Storage limit** may act on (ADR-0359). Sizes of files come from `du` and removals from `rm`, in processes of their own and at the lowest priority, so neither holds the host. A size is what a folder takes counted alone: a file shared by hard links or clones counts in each folder, and removing one may give back less (ADR-0351).

## Language

**Storage measure**:
What was last measured of a **Device kind** or of the folder of an agent, with when, kept until the next measure replaces it.
_Avoid_: snapshot, cached size, statistics

**Kept table**:
A table of the database a **Device kind** counts as its own; the `database` kind counts all the others.
_Avoid_: owned table, tracked table

**Device kind**:
One sort of data Verdikt keeps on this device, with its size, its list and, when it can be removed by hand, how. Each belongs to one family the storage screen groups it under.
_Avoid_: category, data type

**Stored item**:
One thing of a **Device kind**, such as the code of the runs of one task, with its size and whether it comes back once removed. Its last use is that of its task for a worktree and what git ignores in it, else when the user last opened it, or its last write.
_Avoid_: entry, file, record

**Storage scope**:
Where a storage choice applies: by default, to Personal tasks, or to the tasks of one organisation.
_Avoid_: space, level, target

**Storage choices**:
What the user chose about the storage of this device, for each **Storage scope**, which takes from the default what it does not choose itself.
_Avoid_: storage policy, configuration

**Keep rule**:
How long, or how many, of a **Device kind** this device keeps in a **Storage scope**.
_Avoid_: retention, expiry

**Storage exception**:
A member or a repository whose documents the user always keeps on this device, or never has downloaded ahead.
_Avoid_: whitelist, override

**Storage limit**:
How many bytes the user lets Verdikt keep on this device, with what happens past it: what can come back is removed, or nothing more is kept.
_Avoid_: maximum size, quota, cap

**Free-up group**:
What the user can remove at once to give the disk room, such as the caches or the older backups.
_Avoid_: cleanup category, junk

**Custom rule**:
A name or a pattern the user gave, with what happens to the files it matches: removed from worktrees after some days without use, or never sent.
_Avoid_: filter, ignore rule, exclusion

**Task in use**:
A task that is on, or that has a session that is on.
_Avoid_: active task, busy task, open task

**Pinned item**:
A **Stored item** the user asked to keep on this device, by its own pin or by one on what holds it: a folder, the worktree of a task, or the documents a member's task has here. No rule removes it, a **Custom rule** included, nor a folder that holds it.
_Avoid_: favourite, locked item, protected item

**Send kind**:
One sort of data a device may send to an organisation's server, such as conversations or costs.
_Avoid_: shared data, upload type, data category

**Send rules**:
What an organisation decided for each **Send kind**: required, left to the member, or never.
_Avoid_: sharing policy, permissions, consent

**Sending state**:
For one organisation and member, whether each **Send kind** is sent, since when, and whether the **Owed past** was sent.
_Avoid_: sync state, upload status

**Owed past**:
What this device already held of a **Send kind** when it was turned on or became required, or, for conversations, when the server had room again, still to be sent.
_Avoid_: backlog, history, queue

**Pending removal**:
The items a rule is about to remove for good, as the user was shown them, waiting at least seven days, and until Verdikt has run for seven hours, during which the user can undo it.
_Avoid_: scheduled deletion, trash, bin

**Move**:
Leaving on the server alone what this device proved the server holds in full, so nothing is lost. It is never said of a removal.
_Avoid_: offload, archive, cleanup

**Server keep rule**:
How long an organisation's server keeps one kind of what this device may move there, as its storage policy says, shown beside the choice to move.
_Avoid_: server retention, remote policy

**Staying share**:
How many items a rule concerns but leaves here, and how much they weigh, for one reason.
_Avoid_: blocked items, skipped items, leftovers
