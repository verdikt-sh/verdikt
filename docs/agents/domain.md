# Domain docs

Verdikt names its concepts in three places: a glossary map at the root, one glossary per business context, and architecture decision records (ADRs). This page says where they live, how to use them, and the exact format the linters hold them to.

## Before you change code

1. Open `GLOSSARY-MAP.md` to see which contexts exist and how they depend on one another.
2. Open the `GLOSSARY.md` of every context your task reaches.
3. Skim `docs/adr/` for decisions about that area. Only an ADR whose status is `accepted` constrains the code; `proposed` ones are still open.

## Writing them is part of the change

Verdikt is young, so these files only exist if each change writes them. Treat them as part of the work, not as a follow-up:

- **A new business module** (one with a `domain/` or `database/` folder) gets its `GLOSSARY.md` and its entry in `GLOSSARY-MAP.md` in the change that creates it. `verdikt-layout/business-module-has-a-glossary` fails the module file until both exist, and `pnpm lint:glossary` fails while a TODO is left.
- **A new term**, or a term whose meaning moved, goes into the glossary in the change that introduces it in code. An aggregate or entity whose name is not a term of its module's glossary, or is a word the glossary avoids, fails `verdikt-ddd/building-block-is-a-glossary-term`.
- **A new dependency between two modules** gets its line under `## Relationships`, in the same change as the import. `pnpm lint:glossary` fails while the map and the imports disagree.
- **A decision** gets an ADR when it is hard to reverse, surprising without context, and the result of a real trade-off. All three must hold; otherwise, skip it.
- Before you finish a task, check these four points and say in your summary which files you added or updated, or why none were needed.

A technical module (`config`, `logging`, `clock`, `database`, `health`, `system`, `process`, `pty`, `shell-environment`, and any module that offers a capability) has a glossary too. Its first line after the title reads `Capability: <one sentence without "and">`, which `pnpm lint:glossary` checks for every context the map calls `technical`, and its terms are the words its consumers use, not those of the libraries it wraps (ADR-0016).

## Where the files live

```
GLOSSARY-MAP.md
docs/adr/NNNN-<slug>.md
packages/core/src/modules/<context>/GLOSSARY.md
packages/core/src/modules/<context>/docs/adr/NNNN-<slug>.md   (optional)
apps/<app>/src/<context>/GLOSSARY.md                          (a context outside the core)
```

- The map has an entry for each module of the core, business or technical, and for each context with a glossary outside the core, such as `apps/server/src/accounts/GLOSSARY.md`, with a link to its glossary, and it records how they relate.
- A relationship written `A → B` means A supplies something B relies on, so B depends on A: a file of B imports a public file of A. `A ↔ B` means each imports the other.
- Decisions that cross contexts, or concern the repo as a whole, go in the root `docs/adr/`. A decision that only one context cares about may sit in a `docs/adr/` folder inside that context.

## How two modules talk

A module reaches another only through its public files (ADR-0016), in one of two ways (ADR-0023):

- **It calls the service the other exports** when it needs an answer to continue: `PtyService.start` gives the terminal the PTY it runs its program in.
- **It publishes a domain event** when it announces a fact that others react to without it knowing them. The event is a class in a `*.event.ts` of the publishing module, published on the `EventBus` of `@nestjs/cqrs`; the module that reacts imports that event and declares an `@EventsHandler` for it. The publisher never imports the module that reacts.

Two modules never exchange commands or queries: those belong to the bus that `packages/host` and `apps/server` drive (ADR-0015). Either way the dependency is a bullet of the map, drawn from the module imported to the module that imports it, whether it imports a service or an event.

## Using the vocabulary

- In issues, PR descriptions, test names and code, call a domain concept by its glossary term, and never by a synonym the glossary lists under `_Avoid_`.
- If you need a concept the glossary lacks, stop and decide which case you are in: either you are inventing language the domain does not use (rename), or the glossary has a real gap (add the term in the same change).

## Format of `GLOSSARY-MAP.md`

`pnpm lint:glossary` checks it:

- The first line is `# Glossary Map`.
- The only allowed level-two headings are `## Contexts` and `## Relationships`. Prose is free before the first heading and between bullets: the linter only reads bullet lines (`- `) inside the two sections.
- Each bullet under `## Contexts` reads `- [Billing](./packages/core/src/modules/billing/GLOSSARY.md): what it covers`, where the link, resolved from the repo root, is a tracked `GLOSSARY.md`, and the description after the colon is not empty.
- Each bullet under `## Relationships` reads `- **A → B**: why` or `- **A ↔ B**: why`, and both names must already be listed under `## Contexts` higher in the file. Put `## Contexts` first.
- The description of a context starts with `business;` or `technical;`.
- Every `GLOSSARY.md` in the repo, tracked or new, must be linked from the map. A glossary outside the core, such as `apps/server/src/accounts/GLOSSARY.md`, is listed like any other; its relationships are written by hand, since the check below only compares the modules of the core.
- No line of the map or of a glossary holds a `TODO`.
- The relationships are exactly the imports between modules. Each non-spec file of `packages/core/src/modules/<m>/` that imports `@repo/core/modules/<other>/…`, statically or with `import()`, makes `<other>` a dependency of `<m>`; the map must hold that bullet, and no bullet without such an import. `config`, `logging` and `clock` are left out, since every module may use them, and so are specs and `packages/core/src/test-utils/`. A missing bullet is reported on the `## Relationships` line, with the bullet to add.

## Format of a `GLOSSARY.md`

`pnpm lint:glossary` checks every tracked file named `GLOSSARY.md`:

- Line 1 is the only level-one title (`# Billing`).
- At least one line of introduction sits between the title and the glossary: what the context is for, and the names of the code that carries it.
- The file has exactly one level-two heading, `## Language`. Below it, only blank lines, optional `### Group` headings and term entries are allowed.
- A term entry is three lines, then a blank line (or the end of the file):

  ```
  **Invoice**:
  A request for payment sent to one organisation for one billing period.
  _Avoid_: bill, statement
  ```

  - the term in bold followed by a colon, alone on its line;
  - a definition that fits on one line and holds at most two sentences;
  - an `_Avoid_:` line listing at least one synonym the code and the docs must not use.

- A term is defined once per file, whatever its case, and the glossary holds at least one term.
- A word listed under `_Avoid_` is not also a term of the same glossary, and is avoided in favour of one term only.
- Code fences are not allowed in a `GLOSSARY.md` (the example above lives here, not in a glossary).

## Format of an ADR

`pnpm lint:adr` checks every `.md` file directly inside any `docs/adr/` folder:

- The file name is four digits, a hyphen and a lowercase kebab-case slug: `0004-bill-each-organisation-monthly.md`.
- The file opens with front matter holding a `status`. Allowed values: `proposed`, `accepted`, `deprecated`, and `superseded by ADR-NNNN`.
- The title is `# NNNN — Title`, with the same number as the file name.
- A number belongs to one decision across all `docs/adr/` folders. Number a new ADR one above the current maximum; never reuse a number. If another pull request lands the same number first, a bot renumbers yours (ADR-0140).
- Every `ADR-NNNN` written anywhere in tracked files (outside `CHANGELOG.md` files) must point at an existing ADR.

If `main` took your number while your branch was open, the `adr-fix.yml` workflow renumbers your ADRs and pushes the result to your branch: the CI starts it when its ADR check fails on your pull request, and `adr-recheck.yml` when `main` gains an ADR (ADR-0140). Pull that commit before you push again. On a branch from a fork, or by hand, finish rebasing onto `main`, then run `node scripts/lint/adr-format.mts --fix origin/main` once, before you land. It works over the whole branch since `origin/main`: it gives the ADRs the branch added the next free numbers, renames them, and rewrites the references on every line the branch added, whichever commit added it. It prints each move, and nothing when no ADR collides. It refuses to run in the middle of a rebase, where it would see only the commits replayed so far.

Both `lint:adr` and `lint:glossary` run in `pnpm lint:docs`, which `pnpm lint` runs.

## Changing a decision

An accepted ADR's decision is not edited. A fact it states that the code has since made false, such as a name, a number or a tool, is corrected in place. To change what it decided, write a new ADR that names the ADR it replaces and which of its sections change. Then move the old one:

- to `superseded by ADR-NNNN` when the new ADR replaces all of it;
- to `deprecated` when the code it governed is gone;
- nowhere, staying `accepted`, when only part of it is replaced.

## When work contradicts an accepted ADR

Do not override it quietly. Say which ADR is in the way, by number, and why the situation justifies reopening it, then let a person decide. For example: "this needs the desktop host to call the server directly, which ADR-NNNN rules out; worth reopening because offline use is no longer a requirement".
