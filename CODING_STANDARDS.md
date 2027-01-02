# Coding standards

How code is written in Verdikt, for what no tool can check. A rule a machine can check without judgment lives in the linter instead (oxlint, a plugin in `oxlint-plugins/`, or a script in `scripts/lint/`), and its error message says what to do; [`docs/agents/lint.md`](docs/agents/lint.md) maps which lint applies to which files. This page keeps only the judgment calls.

## Everywhere

- **Absence is `null`, even when TypeScript infers `undefined`.** An `undefined` that comes from `Map.get`, `find` or `process.env` is converted with `?? null` where it enters our code. `apps/web` is the exception: React works with `undefined` (optional props, `useRef()`, missing context), so the front follows React's conventions.
- **Behaviour lives in classes.** Exported behaviour belongs to a class its module provides, so the dependency is declared and can be swapped in a test. Keep free functions for code with no owner, such as type guards, types derived from a schema, or helpers under `lib/` and `libs/`.
- **Every process has an owner that kills it.** The process module kills a process's whole tree, descendants that left its group included, on every exit path (stop, natural exit, error, timeout, quit), and keeps it on record until it is confirmed gone. A test, an e2e helper and a dev script own what they start. The one exception is what the user opens through Open in: the process module owns it for a second at most, then releases it to the user (ADR-0061).
- **Work waits only behind work on the same thing.** A queue, a lock or a chain of promises is held per session, task or document, never shared by all of them, so a slow one delays nobody else. One queue for several is right only when their order matters, and the code names that order.
- **A safety rule has one implementation.** A rule that must never drift, such as which processes a kill reaches in a tree, is written once and called from every side that applies it.

## macOS and Linux

Every feature and fix works on macOS and on Linux. A change that works on one platform alone is accepted only when its issue says why, such as an integration with a macOS app. Where the platforms must differ, the code holds the difference this way:

- **What differs is a table, not a fallback.** Each platform's value is chosen: in the core, a `Record<HostPlatform, …>` fed by `CoreConfigService.getHostPlatform()` (ADR-0152), so a new platform fails to compile until it has its entry. Never a test of `darwin` whose other branch Linux takes because nobody thought of it.
- **A branch a unit test can reach takes the platform as an argument**, as `NodeProcessAdapter` in `packages/core/src/modules/process/adapters/process/node-process.adapter.ts` does, so its spec checks each platform on any machine. What only the real platform shows gets an end-to-end spec tagged `@linux` or `@macos`.
- **A difference is written down** in the issue or the pull request, and in an ADR when the choice is hard to reverse, as ADR-0148 does for the shortcuts on Linux.

## Naming

Where glossaries, the map and ADRs live, and the format the linters hold them to: [`docs/agents/domain.md`](docs/agents/domain.md).

- **One word, one meaning per module.** When a word means two things inside one module, either rename one of them or the module holds two contexts and splits.
- **The same word in two modules names two things.** `Session` in two glossaries is two concepts, each defined in its own module. Where they meet, the relationship in `GLOSSARY-MAP.md` says how one maps to the other.
- **Terms are domain words.** A term is something a user or the product talks about, never an implementation detail: no `Manager`, `Data`, `Info`, `Helper` or table name in a glossary. A definition says what the thing is, without saying how it is stored or computed.
- **A technical module speaks its consumers' words.** Its glossary's terms are what its consumers ask for, not the vocabulary of the libraries it wraps.

## Core modules

- **A module is technical or business.** A technical module owns one capability, the thing its consumers ask for, said in one sentence without "and". It may use several outside libraries to deliver it. Two capabilities split into two modules when a consumer could use one without the other, or one adapter could be replaced without the other. When one vendor supplies two capabilities, write two modules on top of the same SDK. A business module owns one domain concept. Code that only coordinates other modules is not a core module; it stays in the application that runs it (`apps/server`, `packages/host`).
- **Folders do not make a module.** A folder of query handlers, each called by exactly one controller of one application and wrapping neither a vendor nor an aggregate, is application code dressed as a module.
- **Count what consumers call.** Model the capabilities Verdikt uses, not everything the vendor sells. A port nobody calls does not get a module.

## Ports and adapters

- **A port is shaped by its consumers.** Write the methods callers need, never a copy of the vendor API: a port that mirrors one vendor can only ever have that one adapter.
- **Name what leaks.** When a vendor detail has to cross the port, give it a named type rather than encoding it in a string.
- **A port exposes capabilities, not a lifecycle.** The adapter handles its own loading and fallbacks, so a caller never knows they exist.
- **A set is read in one call.** A loop or a `map` never asks the database, git, the disk or the server once per item: the port takes the list and answers for all of it, in batches when the list is long. Asking one by one stays right when each answer decides whether to ask for the next.
- **The server reaches its database only through ports.** A repository of `apps/server` is an interface in its module's `database/` folder, and its Kysely class is one adapter the module binds. No type, row, transaction or error code of the database crosses it ([ADR-0325](docs/adr/0325-the-server-reaches-its-database-only-through-ports.md)).
- **Only an adapter knows an outside library.** In the core, the host and the server, a library is imported from a module's `adapters/` or `database/` folder alone, `zod`, `@nestjs/*` and `reflect-metadata` apart. A library that only computes may instead be wrapped by one file of `libs/`. Any other exception names the ADR that allows it ([ADR-0343](docs/adr/0343-an-outside-library-is-known-only-to-an-adapter.md)).
- **Only an adapter reads the clock.** A service injects `ClockService` for an instant, and measures a wait or a time limit with `performance.now()`.
- **A fake adapter passes the same contract spec as the real one.** What both can show is checked by one spec run against both, so a test on the fake says something about the real thing.
- **Dependencies point inward.** Adapters depend on the application layer, which depends on the domain. When a dependency wants to point outward, pass the data in or move the code.
- **The domain imports only the domain.** A file under `domain/` imports `libs/`, its own domain and the domain of a module an ADR or glossary links it to, never a port, an adapter, the server contract, a service, `database/` or `mappers/` (`verdikt-core/domain-imports-only-domain`); the only other entries it reads are `@repo/sdk/step-model`, which model a step runs with, `@repo/sdk/variant-path`, the variant folder layout, `@repo/sdk/author-line`, how an author is named, and `@repo/sdk/label`, the grammar of a label, which core, host and UI share. When the domain needs a shape a port or the contract declares, declare it in the domain and let the port import it; when it needs a limit or a value from outside, the service passes it in.

## Commands and queries

- **A command handler does not dispatch commands.**
- **One command per request.** A controller or an oRPC procedure dispatches a single command; when several steps must happen in order, the write model sequences them.
- **Queries read what they return.** A query that returns entities loads them through their aggregate's repository. A query that returns computed figures can query Kysely itself in the core, inside its handler; on the server it asks a repository port for them. A query handler touches the domain only as far as its response needs.

## Aggregates and the domain

- **Invariants the aggregate cannot see stay outside it.** Uniqueness across a set, or rows that point at the aggregate, are checked in the command handler and backed by a database constraint; an aggregate method that receives the answer as an argument proves nothing.
- **Rules without an owner are domain services.** A stateless rule no aggregate owns is a domain service. Only the rules callers invoke are public; helpers are private and tested through those entry points.

## Database migrations

- **Stored JSON goes through `versionedJson`.** A JSON column, and a JSON or JSONL file the app writes and reads back later, stores its value with a version and validates it on read; a new shape adds a version with its upgrade (`nextVersion`) instead of changing the schema in place. In a JSONL file each line carries its own version, so an upgrade never rewrites the lines already written.
- **A released migration is never edited.** A mistake is fixed by the next migration, since `down` does not exist.
- **An acknowledgement says why it is safe.** A reason in `export const acknowledged = { destructive, rawSql, locking }` names what makes the exception harmless (the table was never released, the builder lacks the statement, the table holds a handful of rows), not what the code does.
- **A Postgres migration keeps the server answering.** The server serves queries while a release migrates, so a change that holds a lock on a populated table for as long as it scans or rewrites it is split instead (ADR-0004): an index is created with its table, a foreign key or check is added `not valid` and validated in a later migration, and a column changes type by expand and contract, a new column, a backfill and a switch.

## Settings

- **A setting lives in `app.db` and in one list.** One zod list holds every setting and its default value, and its table goes through the usual migrations.
- **Only what the user changed is written.** No row means the default, so changing a default reaches everyone who never touched that setting.
- **Reading never writes.** An unreadable value stays as it is in the database and the error is reported, with no silent fallback to the default and no rewrite.

## App and server compatibility

The app and the self-hosted server ship separately, so any app can meet any server ([ADR-0007](docs/adr/0007-the-app-and-the-server-stay-compatible-until-a-floor-says-otherwise.md)). This covers what crosses between them, not the contract between the UI and the host, which ship together.

- **A contract only grows.** Add a procedure or an optional field; never remove, rename or narrow one, and never make an optional field required. To replace something, add the new form beside it and remove the old one after the support window.
- **Ask whether a six-month-old app or server still works.** Answer it for this change in both directions before writing it, because the types only ever see one version.
- **A feature is gated once.** Check what the server announces at the one place that needs it, and say the server must be updated. No fallback path for an older server.
- **A refused batch is never skipped in silence.** When the server refuses a batch the app sends, the app keeps it and retries, or sets aside only the line the server named and sends the rest; either way it logs what it kept or set aside. Moving the cursor past a refused batch loses data nobody will see missing.
- **A floor is the last resort.** Raising it blocks real users, so it needs an entry in the compatibility table and a release note that says who must update, and only after adding beside the old form was shown not to work.

## Web app: platform and layout

- **Targets.** `apps/web` runs in Electron's Chromium and, served by the server, in current desktop Chrome, Edge and Firefox. Vite's default build target covers them; there is no `browserslist`.
- **Small screens.** Screens are designed for desktop and stay usable down to 360 px wide: nothing scrolls sideways, and each screen's main action stays visible and clickable.
- **One notion, one implementation.** A notion the app shows or computes in several places is written once and labelled once, not copied into each feature.
- **Reuse the design system before adding to it.** A new look for an existing element is a `cva` variant in its `components/ui/` file; a new file enters `components/ui/` only when nothing there does the job.
- **Pages scroll in one place.** `min-h-screen` belongs to root layout routes alone, and a nested screen never makes the whole page scroll.
- **A long list mounts only what shows.** A list whose length comes from the user's data, such as tasks, files, comments or lines of a log, goes through `VirtualList` or `VirtualColumns`, or shows a stated maximum and says how many it leaves out. A list the code itself bounds, such as the tabs of a screen, is a plain `map`.
- **Navigation is a link.** Navigating on click goes through `Link`, so middle-click, open-in-new-tab and preloading work. Call `navigate()` only where there is no link to click: after a form is submitted, after an action whose result shows on another route, or from the keyboard.

## Web app: look and copy

- **The UI is in English only.** Copy is written in place, in the component, with no translation layer. Error and state copy is the exception: the host's exception codes, the refusals, the failures and the lasting states take their text from one table, `apps/web/src/lib/messages.ts`, keyed by code, and show it in a toast (through `apps/web/src/lib/notify.ts`), in a banner, or in place.
- **A colour names a role, not a hue.** Each domain status maps to one role token of the theme in one place, so a session's dot, badge, activity line and tab cannot disagree; a new status extends that map instead of picking a colour in its component.
- **Colour is never the only signal.** A status also shows an icon, a shape or a label, and a dot on its own has an accessible name, so the state reads in greyscale and to a screen reader.
- **The brand colour is never a status.** It marks actions and where the user is (the main buttons, the active tab, focus), and its hue stays distinct from every status hue.
- **Bars under the title bar share one height.** A bar that sits right under the title bar of a pane and draws a line across it (the flow strip, the reader's header, a top banner) takes its height from the `header-row` token of `apps/web/src/index.css`, so its line meets the line of the pane beside it across a split. The title bars themselves share their own height.
- **Reduced motion stops the motion.** A reset in `apps/web/src/index.css` cuts every CSS animation and transition under `prefers-reduced-motion: reduce`. Feedback that must keep moving to be understood, such as a spinner, opts back in with `motion-reduce:animate-pulse!`. Motion driven from script, such as `scrollIntoView({ behavior: "smooth" })` or the Web Animations API, escapes the reset and checks `matchMedia("(prefers-reduced-motion: reduce)")` itself.
- **An unfocused window stops endless motion.** Drawing one moving glyph keeps the display pipeline at full rate, so an animation that never ends is a `--animate-*` token of `apps/web/src/index.css`, turned off there under `:root[data-window-unfocused]`. What it says must still read while it stands still, through its icon, label and colour.
- **Values go through `Intl`.** Numbers and dates are formatted by one `Intl` formatter shared from `lib/`; never glue a `%` onto a value, and never prefill an input with an unformatted number. Every enum member gets a label of its own instead of being interpolated into a sentence.

## Web app: state, data and errors

- **Server data has one owner.** Data fetched from the host or server lives in the data layer only and is never copied into component state.
- **`api/` has no UI effects.** Code in `api/` neither shows notices nor writes copy; a component reports what happened through a callback, and its container chooses the feedback and the next screen.
- **A click answers at once.** It shows its result, through `optimisticMutation` when the outcome is known, or a pending state on what was clicked, before the host or the server replies. A failure then takes the result back and says so.
- **Raw error messages are never shown.** A known error code maps to a message of its own and anything else to one generic unexpected-error message. Errors about what the user typed are the exception.
- **An error is shown once.** Inline in the form it concerns, otherwise as a transient notice. Every section renders its own loading, error and empty-list states, so a single failing section leaves the rest of the page usable.
- **Irreversible actions are confirmed.** Deleting or revoking asks for explicit confirmation in a dialog, and a navigation guard stops the user from leaving a screen while a draft is unsaved. A deletion that an Undo in its toast takes back is not irreversible, and happens at once.
