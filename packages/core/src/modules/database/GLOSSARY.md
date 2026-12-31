# Database

Capability: opens the database of the host or the server, migrated when the side chooses: at connection, or on demand.

`CoreDatabaseModule.forSqlite` opens the host's SQLite file and `CoreDatabaseModule.forPostgres` the server's Postgres (ADR-0002). The host migrates before `DatabaseService` is handed out; the server opens its port first and calls `DatabaseService.migrate()` after, while `isMigrated()` tells its routes whether to wait and `pendingMigrations()` tells a command that runs beside it, without migrating, which migrations the database still lacks (ADR-0029). `DatabaseService.inSlowLane()` runs a read that may scan a whole table in the slow lane, and drops what it still had to ask once its reader left.

## Language

**Dialect**:
The kind of database a side runs on, SQLite on the host and Postgres on the server.
_Avoid_: driver, engine, backend

**Migration**:
One forward-only change to the schema or the data, applied once, in order, before the side serves anything that reads the schema.
_Avoid_: upgrade, schema change

**Backup**:
A copy of the SQLite file taken before pending migrations run, kept so a failed migration can be undone by hand.
_Avoid_: snapshot, dump

**Disk full**:
The state of a disk too full to migrate or write the SQLite file it holds.
_Avoid_: out of space, no space left

**Slow lane**:
The few connections of the server's Postgres that the reads marked as slow share between them, in the order their requests came, so that every other call finds a free connection.
_Avoid_: bulkhead, second pool, read replica
