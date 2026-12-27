# Claude account

Capability: signs Claude Code in to several accounts on one device.

`ClaudeAccountService` reads, signs in, signs out and removes an account, says which environment a `claude` needs to run on it, and where its conversations are. The agent account module reaches it through its account provider port (ADR-0298). `ClaudeAccountPort` runs `claude auth status`, `login` and `logout` through `ProcessService` under the owner kind `claude-account`; a sign-in runs with `BROWSER` pointed at a small script that writes the link down, so Verdikt never opens the browser itself. `AccountFolderPort` only reads and writes the disk; `AccountFolderService` holds the rules.

## Language

**Account folder**:
The folder `CLAUDE_CONFIG_DIR` points a `claude` at to run on one account, under `claude-accounts/` beside the host's database, named after the account's id. The own account has none: it runs with the environment of the terminal.
_Avoid_: profile, config copy

**Shared item**:
A file or folder of Claude Code's own folder that each account folder links to, such as `settings.json` or `skills`. The conversations and the prompt history are never one.
_Avoid_: synced setting

**Conversations of an account**:
The folder under `claude-conversations/` the `projects` of an account folder links to. It stays when the account is removed.
_Avoid_: shared projects
