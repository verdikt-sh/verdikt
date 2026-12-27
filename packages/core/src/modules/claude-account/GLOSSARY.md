# Claude account

Capability: signs Claude Code in to several accounts on one device.

`ClaudeAccountService` reads, signs in, signs out and removes an account, says which environment a `claude` needs to run on it, and where its conversations are. The agent account module reaches it through its account provider port (ADR-0298). `ClaudeAccountPort` runs `claude auth status`, `login` and `logout` through `ProcessService` under the owner kind `claude-account`; a sign-in runs with `BROWSER` pointed at a small script that writes the link down, so Verdikt never opens the browser itself. A `claude` of an added account gets each **Outside sign-in** blank, in its environment and in `--settings`; when Claude Code still uses one, the account counts as signed out. Account folders are under `claude-accounts/` beside the host's database, named after the id of the account, and their `projects` links to a folder of `claude-conversations/`, which stays when the account is removed. `AccountFolderPort` only reads and writes the disk; `AccountFolderService` holds the rules.

## Language

**Account folder**:
The folder of Claude Code's settings and sign-in for one added account; the own account has none.
_Avoid_: profile, config copy

**Outside sign-in**:
What Claude Code would use instead of the sign-in of an account: an API key, a token, a key helper, another provider or another address, from the shell or a settings file.
_Avoid_: override, credential leak

**Shared item**:
A file or folder of Claude Code's own folder that each account folder links to, such as `settings.json` or `skills`. The conversations and the prompt history are never one.
_Avoid_: synced setting

**Conversations of an account**:
The conversations Claude Code wrote on one account, kept apart from its account folder.
_Avoid_: shared projects
