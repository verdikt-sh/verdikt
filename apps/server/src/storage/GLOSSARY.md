# Server storage

How much of each kind of data the organization's server keeps, what it is meant to keep of it, and the deletion of the rest (ADR-0194). The module knows no kind's tables: the module that owns a kind registers a `StoredKind` with `StorageService`, and the storage measures every kind at startup, then each hour. `SetStoragePolicyCommand` sets a policy and publishes `StoragePolicyChangedEvent`; `StoragePruningService` then prunes the kind, and prunes every kind again each hour, calling the module that owns it. `StorageChangedEvent` tells that a policy change or an hourly measure moved what the storage shows. `StorageAlertService` opens and closes the storage alerts after each measure and publishes `StorageAlertChangedEvent`; `GetStorageStatusQuery` tells every member whether one is open, and an owner or an admin which.

## Language

**Stored kind**:
One kind of data the organization's server keeps and can measure: the conversations, documents, comments, frictions, skill uses or load history. The module that owns the data measures it.
_Avoid_: data type, category, table

**Storage policy**:
What an organization wants done with one stored kind: whether to keep it, for how many days at most, and up to how many bytes; its revision counts its changes. It is confirmed once a member set it in the app: the one the server seeds at its first start is not, and deletes nothing on its own.
_Avoid_: retention, quota, rule

**Prune**:
To delete, from one stored kind, what its confirmed storage policy does not keep, the oldest first. The preview of a policy is the size of what it would prune.
_Avoid_: purge, clean up, expire

**Storage snapshot**:
The bytes and the count of one stored kind as last measured on one UTC day.
_Avoid_: sample, metric, backup

**Storage alert**:
The stretch of time during which a stored kind fills 80% or more of the most its storage policy keeps, or the server's disk is 80% full or more; it opens when a measure reaches that share, and closes when one falls below it.
_Avoid_: warning, quota alert, threshold
