---
status: accepted
---

# 0022 — The core reads the time from one clock, and entities receive it

`Entity` stamped `createdAt` and `updatedAt` with `new Date()` in its constructor, and wrapped its props in a `Proxy` that moved `updatedAt` to `new Date()` on every assignment. The `Proxy` came from an earlier project. It missed every nested change, moved `updatedAt` when a value was written back unchanged, and read the time at a place no test or caller controls. The sync between machines keeps the last writer field by field, by comparing these dates, so they must all come from one clock that a test can set.

So, as T3 Code passes `now` into its deciders and reads it from a `Clock` service:

- **The `clock` technical module is where the core reads the instants it stores.** `ClockService.now()` reads it through `ClockPort`, from `SystemClockAdapter`, or, in tests and in the fake adapter mode, from `FakeClockAdapter`, which stands still until a test sets or advances it. What no entity stores does not read it: a wait is measured with `performance.now()`, and `ProcessPort` answers the time a process started ([ADR-0337](0337-an-outside-library-is-known-only-to-an-adapter.md)). Every module may use it, like `config` and `logging`, so `GLOSSARY-MAP.md` leaves the link out.
- **An entity never reads the time.** `Entity` takes `createdAt` and `updatedAt` from whoever builds it, and has no `Proxy`. A business method takes the instant as an argument, `at: Date`, and calls the protected `touch(at)` itself, only when it really changes something.
- **The service reads the clock**, once per command and before any transaction opens (ADR-0018), and passes the instant down. A soft delete is a business method too: `delete(at)` sets `deletedAt` and touches the entity, and the repository's `delete` only writes the `deletedAt` and `updatedAt` the aggregate carries, refuses an aggregate that was not deleted first, and still answers whether it deleted a row. No repository injects `ClockService`.
- **`verdikt-ddd/domain-never-reads-the-clock`** refuses `new Date()`, `Date()` and `Date.now()` in `libs/ddd/` and in every `domain/` folder. `new Date(value)` stays allowed, so a spec builds a fixed instant.

A business module follows the same shape: each method of the aggregate that changes its state takes `at`, the service injects `ClockService`, and its specs check the exact instants. `createCoreTestingModule` puts a `FakeClockAdapter` behind `ClockService` and returns it as `clock`.

The cost is one more argument on every business method that changes an entity, even when no one reads its `updatedAt`, as on a terminal.
