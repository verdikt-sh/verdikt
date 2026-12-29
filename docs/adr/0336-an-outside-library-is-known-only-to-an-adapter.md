---
status: accepted
---

# 0336 — An outside library is known only to an adapter

The core, the host and the server are hexagonal by rule, but no rule said where an outside library may be imported. A domain service and a mapper parsed YAML themselves, the server's `AuthService` called Better Auth, a service of the core re-exported a type from an adapter, and several services read the computer's clock although [ADR-0022](0022-the-core-reads-the-time-from-one-clock-and-entities-receive-it.md) gives them one. Replacing any of these meant finding every file that knew it.

- **Only an adapter imports an outside library.** In `packages/core`, `packages/host` and `apps/server`, that is a file of a module's `adapters/` or `database/` folder, and never a port. A type and an `import()` count as much as a value. `verdikt-hexagonal/outside-libraries-stay-in-adapters` holds it.
- **Some libraries are the language of the code.** `zod`, `@nestjs/*` and `reflect-metadata` are free everywhere: every module is written with them, and a port in front of them would only repeat them.
- **An exception names its ADR.** `outside-library-exceptions.js` lists each library, the files that may import it and the ADR that allows it. The rule's spec fails when the ADR is not accepted, or when no file needs the exception any more.
- **A library that only computes may be wrapped by one file of `libs/`.** It reads no disk, network or clock, so a port and a fake would add nothing a test needs. `libs/yaml/yaml.ts` answers a value and the line of a key, and the domain, which imports `libs/` but no port, never sees the parser.
- **The HTTP edge of the server speaks Express.** A controller, a middleware, an exception filter or a response helper receives Express's request or response from Nest, so its type may be imported there and nowhere else.
- **Only an adapter reads the clock.** `verdikt-hexagonal/only-an-adapter-reads-the-clock` refuses `new Date()`, `Date()` and `Date.now()` in the core and the server outside `adapters/`. A wait or a time limit is measured with `performance.now()`, which a change of the computer's time does not move. A process start time is compared with the system's own table, so `ProcessPort` answers it, not the clock a test stops. The host stays out: it stores no instant, and only prints how old something is.

**Kysely stays in the services of the core.** [ADR-0017](0017-each-module-reaches-only-its-tables-typed-by-hand-and-read-the-same-on-both-databases.md) has a service query its module's own tables, and this does not reopen it: `services/`, `mappers/` and `queries/` of the core are an exception that names it. The domain and the ports are not. The server has no such exception ([ADR-0325](0325-the-server-reaches-its-database-only-through-ports.md)).

Set aside: a port in front of the YAML parser, which the domain could not import; one `no-restricted-imports` list per package, which names the libraries to refuse, so a new one is free until someone thinks of it.

The cost is a list of exceptions to keep, and an adapter for each new library.
