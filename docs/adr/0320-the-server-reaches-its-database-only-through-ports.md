---
status: accepted
---

# 0320 — The server reaches its database only through ports

Two of the server's repositories had a port; the others were Kysely classes injected as they were into services, handlers and guards, `StorageService` handed SQL helpers to the other modules, two values of the auth module were typed as rows, and the startup ran SQL itself. Any of them could grow a query of its own, and a service could not be tested without casting a fake to a class.

**Postgres stays the only database.** Its queries and its migrations do not change. Another database for the server, or an in-memory version of every repository, is a separate decision that this one neither takes nor prepares beyond the ports.

- **One port per repository, owned by its module.** `src/<module>/database/<name>.repository.port.ts` holds the interface, its token and the plain types it speaks. The Kysely class beside it is one adapter, bound to the token in the `*.module.ts`. Unlike a port of the core, it does not extend `RepositoryPort`: most of these answer figures or rows received from an app, not aggregates.
- **Nothing of the database crosses a port**: no Kysely or `pg` type, no row, no transaction, no Postgres error code. A transaction stays inside one method (ADR-0018). A caller that must act while the database holds a lock passes a function, or receives a narrow object such as `LockedCopy`.
- **What only adapters call gets no port.** The advisory locks, the sync sequence, the synced write and the mappers take a transaction and stay beside the repositories that share them; SQL that several modules share sits in `src/libs/postgres/`.
- **A library that needs the driver takes it from one named adapter**: Better Auth from `PostgresAuthDatabaseAdapter`. The probe and the warnings of the startup sit behind `ServerDatabasePort` the same way.

`verdikt-server/database-stays-behind-ports` holds the boundary, with the `verdikt-persistence` rules that make sense on the server; [`docs/agents/lint.md`](../agents/lint.md) says which do not, and why. On the server, a query handler no longer queries Kysely itself.

The cost is a second file per repository, and a method declared twice.
