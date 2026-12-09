---
status: accepted
---

# 0186 — A domain reads the published language of another module's domain

[ADR-0016](0016-a-core-module-owns-one-capability-behind-a-public-surface.md) lets one module reach another only through its public surface, and `verdikt-core/domain-imports-only-domain` keeps a file under `domain/` from importing a service, a port or an adapter. Together they left a domain that needs another module's vocabulary (the effort and permission mode of a session in a flow step, the level of a skill and the caller of a skill use in a skill-use line) no import it was allowed to make: the service that re-exported the vocabulary is outward, and the domain that declares it is private. Copying the lists into each domain lets them drift, and moving them into `@repo/core/libs/` passes business vocabulary off as a technical library.

**A file under a module's `domain/` may import the `*.types.ts` and `*.catalog.ts` of another module's `domain/`**, the published language of that module in domain-driven design: its value lists, the types built from them and their guards. `verdikt-core/imports-only-public-api` allows these files on top of the events and exceptions it already allowed: an aggregate, an entity or a domain service of another domain stays private, and code outside a `domain/` still reads the vocabulary through the service or port types the module exports. Dependencies still point inward, domain to domain, never to a service, a port or an adapter.

A module that changes a list it publishes this way changes the domains that read it, which the typecheck shows. We accept that coupling, which already existed through the service, in exchange for one place per list.
