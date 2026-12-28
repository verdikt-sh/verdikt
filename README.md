<p align="center">
  <img src="apps/desktop/build/icon.svg" alt="" width="128" height="128" />
</p>

<h1 align="center">Verdikt</h1>

<p align="center"><strong>Agents write. You decide.</strong></p>

<p align="center">
  <a href="https://github.com/verdikt-sh/verdikt/actions/workflows/ci.yml"><img src="https://github.com/verdikt-sh/verdikt/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/verdikt-sh/verdikt/releases"><img src="https://img.shields.io/github/v/release/verdikt-sh/verdikt?sort=semver" alt="Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
</p>

<p align="center">
  <img src="docs/assets/task-view.png" alt="A task in Verdikt: the agent's terminal beside the plan it wrote, with a teammate's comment thread" width="100%" />
</p>

## What is Verdikt

Verdikt is a desktop app that runs coding agents, such as Claude Code, Codex and Grok, on your own Mac or Linux machine. Each task gets its own git worktree, its terminals and its documents: you write the prompt, the agent works, and you read and comment on what it produced before anything ships. A team shares its tasks, documents and comments through a server it hosts itself.

Verdikt is young and moves fast. It runs on macOS, and on Linux distributions built on Debian, such as Ubuntu.

## Features

- **One worktree per task.** Tasks run side by side on the same repository, each on its own branch, folder and range of ports.
- **Agents in real terminals.** Your agent runs in a terminal of the app, with its status shown on the task; your own shells sit next to it.
- **Read and comment.** The task's Markdown and HTML documents open in a reader, where you pin comments to passages for the agent or your team.
- **Repository scripts.** Scripts a repository keeps in `.verdikt` run in a task's worktree once you trust them.
- **Archive and restore.** A finished task is archived and its worktree cleaned up; restoring it brings everything back.
- **Shared with your team.** A server your organization hosts syncs tasks, documents and comments between its members, and keeps a copy of their agents' conversations.
- **Built to be fast.** A screen that lags or a click that waits on the network is treated as a bug.

## Download

### macOS

1. Download `Verdikt-<version>-arm64.dmg` for an Apple Silicon Mac, or `Verdikt-<version>-x64.dmg` for an Intel Mac, from the [Releases](https://github.com/verdikt-sh/verdikt/releases) page, open it and drag Verdikt into Applications.
2. A release whose notes say it is notarized opens at once, and updates itself from then on: when a newer release is out, Verdikt downloads it in the background and offers to restart. A release signed ad hoc, as every release before the first notarized one, is refused by macOS the first time and does not update itself. Open **System Settings → Privacy & Security** and click **Open Anyway**, or run:

   ```sh
   xattr -dr com.apple.quarantine /Applications/Verdikt.app
   ```

### Linux

Download `Verdikt-<version>-amd64.deb` for an Intel or AMD machine, or `Verdikt-<version>-arm64.deb` for an ARM one, then install it:

```sh
sudo apt install ./Verdikt-<version>-amd64.deb
```

Verdikt keeps your sign-in to an organisation in the system keyring, such as GNOME Keyring or KWallet, which most desktops start for you. On Linux, Verdikt tells you when a newer release is out: install it the same way.

`SHA256SUMS.txt` lists the SHA-256 sum of each download.

### Verdikt Beta

Each release also offers Verdikt Beta, and the betas published ahead of a release, tagged `vX.Y.Z-beta.N` and marked as pre-releases, offer only it. Verdikt Beta installs next to Verdikt, keeps its own data, and tells you of the next beta or stable release, whichever is higher. Install it the same way from the `Verdikt-Beta-<version>-…` downloads: on macOS it opens as `/Applications/Verdikt Beta.app`, and on Linux it installs as the `verdikt-beta` package.

To build it from source, see [Development](#development).

## Quick start

1. Open Verdikt and add a git repository of your machine.
2. Create a task: write what you want done.
3. Turn the task on: the agent starts in the task's worktree with your prompt.
4. Read what it wrote, comment, and iterate until you are happy with it.

Verdikt starts the coding agents installed on your machine, any one of them or several; install and sign in to [Claude Code](https://docs.anthropic.com/en/docs/claude-code/overview), [Codex](https://developers.openai.com/codex/cli) or Grok first.

## Self-hosting

A team shares one Verdikt server, a Node service with a Postgres database, run by Docker compose:

```bash
docker compose up --detach --build --wait
```

[`docs/self-hosting.md`](docs/self-hosting.md) covers the settings, the first admin link, backups and updates.

## Documentation

- [Roadmap](https://verdikt-sh.github.io/verdikt/): where Verdikt is going, track by track, with the issue behind each step.
- [`docs/flows.md`](docs/flows.md): chain skills into a flow.
- [`docs/commands.md`](docs/commands.md): everything the app does, as commands of the terminal.
- [`docs/self-hosting.md`](docs/self-hosting.md): run the server for your organization.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): how to report a bug, propose a change and send a pull request.
- [`docs/agents/`](docs/agents/): how the repo is tested and linted, and how its domain is documented.
- [`docs/adr/`](docs/adr/): the architecture decisions, one record each.
- [`AGENTS.md`](AGENTS.md): what a coding agent working on this repo must know.

## Development

Verdikt is TypeScript in one pnpm and turbo monorepo: an Electron app (`apps/desktop`), its interface (`apps/web`), the host that runs agents on your machine (`packages/host`), a core shared with the server (`packages/core`) and the server (`apps/server`).

```bash
pnpm install   # also installs the git hooks
pnpm dev       # the desktop app, with hot reload
pnpm check     # the whole lint, the typecheck and every unit test
```

[`CONTRIBUTING.md`](CONTRIBUTING.md) lists what you need and how a change gets in.

## Community

- Bugs, feature requests, questions and ideas: [GitHub Issues](https://github.com/verdikt-sh/verdikt/issues).
- Security issues: see [`SECURITY.md`](SECURITY.md), never a public issue.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
