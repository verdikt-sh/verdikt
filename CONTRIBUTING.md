# Contributing to Verdikt

Thank you for helping. This page says how a change gets into Verdikt, from the issue to the merge, and how to work on the code. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Issues first

Every change starts as an issue, so that nobody spends time on a pull request that will not land.

- **A bug**: open an issue with the Bug form. Give the steps to reproduce it, what you expected and what happened, and your Verdikt version and your system with its version.
- **A feature**: open an issue with the Feature form. Say what you are trying to do and why the app does not let you do it today, before how it should work.
- **Anything else** that needs a change in the repository, such as docs or tooling: the Other form.
- **A question or an idea still taking shape**: the Other form too.
- **A security issue**: never a public issue; see [`SECURITY.md`](SECURITY.md).

The form you pick proposes the issue's type: Bug, Feature or Task for the Other form. An issue opened from the `gh` CLI or the API skips the forms, so propose its type with a line of its own in the body, `/type bug`, `/type feature` or `/type task`; without one, the bot reads the form's headings if the body follows one.

Write the issue yourself, in your own words. An issue a person wrote, with what they saw and what they need, is worth more to us than a long generated one, and the forms ask you to confirm it. The exception is an issue sent with **Report a problem** in the app: it holds your words and parts Verdikt adds, each marked as such, and you review the whole text before it is sent.

## Triage

A new issue gets its proposed type and the `needs-bot` label, whoever opened it and however. A triage bot then confirms or corrects the type: Bug for a fix that changes neither what Verdikt does nor how it looks, Feature for a change to the product, Task for anything else. It also gives the issue a level, the label `low`, `medium` or `high`, which says how much thought the change needs and so who takes it. It removes `needs-bot`, and adds `needs-triage` when it cannot tell the type or the level. A maintainer settles the type of a `needs-triage` issue, and gives any issue one of these:

| Label         | Means                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `accepted`    | The change is agreed: anyone may pick it up.                                                                                       |
| `needs-repro` | We could not reproduce it yet. A bot asks for the steps, and closes the issue after 14 days without an answer; it can be reopened. |
| `wontfix`     | Not a change Verdikt will make. A bot explains and closes the issue as not planned.                                                |
| `duplicate`   | Already tracked in another issue. A bot closes it as not planned.                                                                  |

The level of an issue, set by the triage bot, needs no maintainer to confirm it:

| Level    | Means                                                                                                                       |
| -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `low`    | Straightforward, with no complex logic: an agent implements it.                                                             |
| `medium` | One clear solution, but it reaches the domain or many places: an agent implements it, checking every consequence with care. |
| `high`   | Several possible designs, a decision only a person can make, or not scoped enough: left to a person until it is `scoped`.   |

A maintainer adds `scoped` to a `high` issue once they have settled its design: the screens and the product decisions are written in the issue.

## Pull requests

1. **Pick an issue**, preferably an `accepted` one, and comment `/assign` on it. A bot assigns it to you, or tells you who already has it.
2. **Branch** from `main`, named `<type>/<slug>`, such as `fix/terminal-resize`.
3. **Make the change**, with its tests and the docs it changes (see [Docs to keep true](#docs-to-keep-true)).
4. **Open the pull request** with `Closes #<issue>` in its description. The template asks what changed and why, how you tested it, and for screenshots when the interface changes.

The title of a pull request follows [Conventional Commits](https://www.conventionalcommits.org/), as each commit does: `<type>(<scope>)?: <summary>`, for instance `fix(terminal): keep the cursor after a resize`. The CI checks it, since the pull request is squashed into one commit of that title. A pull request merges once the CI is green; your branch does not need to be up to date with `main`.

The CI runs on each push to a pull request. For a first-time contributor, a maintainer approves the first run. The end-to-end tests that need macOS run only on the release pull request and on `main`, so a regression only macOS shows may surface there, after your merge.

How a version is released, as betas then as a stable release, is in [docs/releasing.md](docs/releasing.md).

### Coding agents

You may write code with a coding agent. What you submit is yours: you read it, you can explain it, and you answer the review. [`AGENTS.md`](AGENTS.md) is what an agent working on this repo must know; point yours at it.

The project's own agents take issues on their own, by type and level, in this order: Bug `low`, Bug `medium`, Feature `low`, Feature `medium`, Task `low`, Task `medium`, then, last, Bug, Feature and Task `high` issues that also carry `scoped`. An agent implements a `low` or a `medium` issue the same way, test first and then a code review, and looks harder at what a `medium` one reaches. A scoped `high` issue goes through research, a design and a structure outline before the code, built from the decisions written in the issue. A `high` issue without `scoped` is left to a person.

## Working on the code

### What you need

- macOS or Linux (a glibc distribution such as Ubuntu or Debian). On Linux, `xvfb-run pnpm test:e2e` runs the end-to-end tests without opening windows on your desktop.
- [pnpm](https://pnpm.io/installation) 12. pnpm downloads the Node.js version the repo pins on its own. Use pnpm for every package command, even to look a package up with `view`: the repo refuses npm.
- Docker, for the server in development and the integration tests. Any runtime with a Docker socket works.
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code/overview), to try what starts an agent. The tests use a fake agent and do not need it.

### Run it

```bash
pnpm install      # installs the dependencies and the git hooks
pnpm dev          # the desktop app, with hot reload
pnpm dev:server   # the server and its Postgres, through Docker compose
```

Each git worktree gets ports and app data of its own, so two worktrees can run `pnpm dev` side by side; `pnpm worktree:down` stops the containers of the current one. A worktree manager that reads `orca.yaml` runs `pnpm install` when it creates a worktree and `pnpm worktree:down` before it removes one, and copies the gitignored files listed in `.worktreeinclude` from the main checkout. In the main checkout, such as a fresh clone, stop them with `docker compose down`, and add `--volumes` to drop the dev database too. To open an invitation or a reset link in the app of `pnpm dev`, run `pnpm dev:link <link>` with the `verdikt-dev://` link or the server's https link: the first admin's is in the logs of `pnpm dev:server`.

### Checks

The CI is the truth, and the git hooks run a fast subset of it:

- the **pre-commit** hook formats and lints the files you staged, and runs knip for unused exports and files;
- the **commit-msg** hook checks the Conventional Commits format;
- the **pre-push** hook runs `pnpm check:push`: the lint of the files changed since `origin/main`, the typecheck and the unit tests your change reaches; the CI runs the whole lint and every test.

[`docs/agents/testing.md`](docs/agents/testing.md) says which command runs which tests, and how to run a single spec with `pnpm test:one`. [`docs/agents/lint.md`](docs/agents/lint.md) maps every guard of the repo: the lint rules, the scripts that check what a linter cannot, and how to add a rule. When a guard blocks you for a bad reason, say so in the pull request rather than silencing it.

Run the end-to-end tests through `pnpm test:e2e`, never with `playwright test` directly: the script refuses a build older than its sources, so a run never tests yesterday's code.

### Personal information

Nothing personal goes in the repository: no name, email, path of your home folder, machine name or tool of your own. To check your changes for it, list what you want kept out in a `.personal-info.local` file at the root of the repo, one entry per line: the file is gitignored, and from then on `pnpm lint:personal-info` and the pre-commit hook refuse those entries and your machine's identity in the repo. Without that file the check does nothing.

## Docs to keep true

- [`CODING_STANDARDS.md`](CODING_STANDARDS.md) holds the judgment calls no lint can make.
- Verdikt follows domain-driven design. Each bounded context names its concepts in its `GLOSSARY.md`, `GLOSSARY-MAP.md` links them, and hard-to-reverse choices are recorded in `docs/adr/`. A change that settles a term, creates a module, links two modules or makes such a choice updates them in the same pull request. [`docs/agents/domain.md`](docs/agents/domain.md) gives their format.
- A change that touches a bounded context, a glossary or an ADR can be reviewed with the `context-reviewer` sub-agent of `.claude/agents/`. A change to a screen is walked in the running app with `pnpm dev`, and runs the end-to-end specs that reach it.

## The roadmap

The [public roadmap](https://verdikt-sh.github.io/verdikt/) is drawn from [`docs/roadmap/roadmap.json`](docs/roadmap/roadmap.json), the only file of it edited by hand. Each issue's state (closed, open with a pull request, open) is read live from GitHub, so closing an issue needs no change to it. A pull request updates it in the same pull request when it:

- **starts an epic**: set the epic's `h` to `now`;
- **ships an epic**, the last of its issues: set `h` to `done` and `shipped` to the versions it came in, such as `0.7 → 0.8`;
- **opens an issue that belongs to an epic**: add `[<number>, "<a short label>"]` to the epic's `issues`, or replace the `0` of the item it now tracks (`0` marks an item with no issue yet); an issue outside every track goes in `upkeep`.

An epic is `{ "id", "h", "title", "why", "issues", "needs" }`, where `h` is its horizon, `done`, `now`, `next` or `later`, and `needs` lists the ids of the epics it waits for. A track lists its epics in the order they unlock one another. Set `updated` to the day of the change.

## Resolving conflicts

- `pnpm-lock.yaml`: take either side, then run `pnpm install`.
- An ADR number taken on `main` while you worked: on a branch of this repository, a bot renumbers yours and its references and pushes the commit; pull it. From a fork, once the rebase is done, `node scripts/lint/adr-format.mts --fix origin/main` does the same.
- `GLOSSARY-MAP.md`: `pnpm lint:glossary` checks the result.

## License

Verdikt is under the [MIT License](LICENSE). By contributing, you agree that your contribution is licensed under it too.
