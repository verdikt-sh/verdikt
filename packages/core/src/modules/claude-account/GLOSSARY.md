# Claude account

Capability: signs Claude Code in to several accounts on one device.

`ClaudeAccountService.accounts()` gives the accounts of Claude Code, which [Account folder](../account-folder/GLOSSARY.md) keeps under `claude-accounts/` as `CLAUDE_FOLDER_LAYOUT` says; the agent account module reaches it through its account provider port (ADR-0298, ADR-0334). `ClaudeAccountPort` runs `claude auth status`, `login` and `logout` through `ProcessService` under the owner kind `claude-account`; a sign-in runs with `BROWSER` pointed at a small script that writes the link down, so Claude Code never opens the browser itself. A `claude` of an added account gets each **Outside sign-in** blank, in its environment and in `--settings`; when Claude Code still uses one, the account counts as signed out. The `projects` of an account folder links to a folder of `claude-conversations/`.

## Language

**Outside sign-in**:
What Claude Code would use instead of the sign-in of an account: an API key, a token, a key helper, another provider or another address, from the shell or a settings file.
_Avoid_: override, credential leak
