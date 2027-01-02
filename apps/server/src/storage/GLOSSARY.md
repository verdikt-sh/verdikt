# Server storage

How much of each kind of data the organization's server keeps, what it is meant to keep of it, and the deletion of the rest (ADR-0194). The module knows no kind's tables: the module that owns a kind registers a `StoredKind` with `StorageService`, and the storage measures every kind at startup, then each hour, along with the **Fixed kinds**. `SetStoragePolicyCommand` sets a policy and publishes `StoragePolicyChangedEvent`; `StoragePruningService` then prunes the kind, and prunes every kind again each hour, calling the module that owns it, unless a **Deletion hold** is open. Each hour it also has the modules erase their **Leftovers**. A change that may delete more is a **Pending change** first (ADR-0354). Each batch of a prune checks its `PruneGrant` again: the revisions of the policy and of the total limit it was asked under, and the hold. `StorageTotalService` holds the server to the **Total limit** after each measure, and deletes nothing when that could not bring it back under. `StorageChangedEvent` tells that a policy change or an hourly measure moved what the storage shows. `StorageAlertService` opens and closes the storage alerts after each measure and publishes `StorageAlertChangedEvent`; `GetStorageStatusQuery` tells every member whether one is open, and an owner or an admin which.

## Language

**Fixed kind**:
What the server always keeps, and only measures: the costs, tasks, automations and members. No storage policy applies to it.
_Avoid_: system data, metadata, read-only kind

**Stored kind**:
One kind of data the organization's server keeps and can measure: the conversations, documents, comments, frictions, skill uses or load history. The module that owns the data measures it.
_Avoid_: data type, category, table

**Leftover**:
A content nothing shown in the app names any more, such as a replaced document. Its module registers it with `StorageService.registerLeftovers`; no storage policy applies to it, it is not measured, and it is erased seven days after it was left.
_Avoid_: orphan, garbage, old version

**Storage policy**:
What an organization wants done with one stored kind: whether to keep it, for how many days at most, for how many days after its task was archived, up to how many bytes, and whether to delete the oldest or to stop once full; its revision counts its changes. It is confirmed once a member set it in the app: the one the server seeds at its first start is not, and deletes nothing on its own.
_Avoid_: retention, quota, rule

**Pending change**:
A stricter storage policy or **Total limit** that was set but applies only seven days later, and can be undone until then. The storage status tells every member what each one will delete, how much and when.
_Avoid_: draft, scheduled deletion, grace period

**Total limit**:
The most bytes the server keeps for the organization, all kinds together, the fixed ones included.
_Avoid_: cap, disk limit

**Deletion hold**:
The time during which the server deletes nothing: from its start to the first pull of an app, and the seven days after a restore.
_Avoid_: freeze, pause, lock

**Restore mark**:
A numbered blob the server writes at each start and each day; one ahead of the number its database holds means that the database went back.
_Avoid_: checkpoint, epoch, heartbeat

**Held bytes**:
The part of the conversations that exists only on this server, since their member moved them off their device.
_Avoid_: reserved bytes, archive size

**Storage breakdown**:
What the stored kinds hold by member, by repository and by state of the task, the members who left counted together.
_Avoid_: report, usage detail

**Prune**:
To delete, from one stored kind, what its confirmed storage policy or the **Total limit** does not keep, the oldest first. The preview of a policy is the size of what it would prune.
_Avoid_: purge, clean up, expire

**Storage snapshot**:
The bytes and the count of one stored or fixed kind as last measured on one UTC day.
_Avoid_: sample, metric, backup

**Storage alert**:
The stretch of time during which a stored kind fills 80% or more of the most its storage policy keeps, the server 80% or more of its total limit, or the server's disk is 80% full or more; it opens when a measure reaches that share, and closes when one falls below it.
_Avoid_: warning, quota alert, threshold
