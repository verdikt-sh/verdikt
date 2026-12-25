# AGENTS.md

Verdikt is a desktop app, built on Electron, that runs coding agents on the user's machine, plus a self-hostable server an organisation shares. Everything is TypeScript in one pnpm and turbo monorepo.

## What matters most

Verdikt must be fast, efficient and pleasant to use: the bar is Linear. A screen that lags, a click that waits on the network, a needless step or a cluttered view is a bug, not a detail. [`CODING_STANDARDS.md`](CODING_STANDARDS.md) says how the code stays fast.

Everything stays modular: a new feature, library, database or client arrives as an addition, not a rewrite. Every technology sits behind a port, every UI talks to the host only through the `packages/sdk` contract, and the core never knows where it runs. When a change forces you to edit what exists instead of adding an adapter or a module, a seam is missing: say so and propose it.

The repo is built on guards: lint rules, checks and tests. Follow them rather than work around them, and when one blocks you for a bad reason, say so instead of silencing it.

Code is formatted with oxfmt and linted with oxlint. `pnpm lint:touched` formats and lints the files you staged, changed or created, and runs knip; `pnpm lint` checks the whole repo. What each guard checks is in [`docs/agents/lint.md`](docs/agents/lint.md). `pnpm check:push` runs what the push hook runs, `pnpm check` the same with the whole lint, and [`docs/agents/testing.md`](docs/agents/testing.md) says which test command runs what.

## The running app

Never quit, kill, relaunch or replace a running Verdikt you did not start, whatever its channel. Never kill by pattern (`pkill -f`, `killall`, `pgrep | kill`): your own process has this worktree's path in its argv. Kill only a PID you captured at launch. Reproduce with `pnpm dev` in a worktree.

## Domain docs

- Verdikt follows domain-driven design: each bounded context names its concepts in its `GLOSSARY.md`, and the code, tests and messages use those terms.
- One concept, one term: a new term must not overlap one a glossary already defines. Reuse or sharpen the existing term instead.
- Before coining a term, look for the one the field already uses (a standard, a library, a similar product or technology) and take it, so the vocabulary stays the one people already know.
- Before you finish, check whether your change settled a term, created a module, linked two modules or made a hard-to-reverse choice, and update the module's `GLOSSARY.md`, `GLOSSARY-MAP.md` or `docs/adr/` in the same change.

## Language and personal setup

Nothing personal goes in the repo: no name, email, address, device, account or tool of the developer's own. That belongs in their own agent config, and `pnpm lint:personal-info` refuses what it can find of it.

Everything written in the repo is in English. What only the developer reads, such as your replies, a review page or a prompt for another worktree, is in the developer's language when their own agent config names one, and in English otherwise.
