# Claude account

Capability: signs Claude Code in to several accounts on one device.

`ClaudeAccountService.accounts()` gives the accounts of Claude Code, which [Account folder](../account-folder/GLOSSARY.md) keeps under `claude-accounts/` as `CLAUDE_FOLDER_LAYOUT` says; the agent account module reaches it through its account provider port (ADR-0298, ADR-0334). `ClaudeAccountPort` runs `claude auth status`, `login` and `logout` through `ProcessService` under the owner kind `agent-account`; a sign-in runs with `BROWSER` pointed at a small script that writes the link down, so Claude Code never opens the browser itself. A `claude` of an added account gets each **Outside sign-in** blank, in its environment and in `--settings`; when Claude Code still uses one, the account counts as signed out. The `projects` of an account folder links to a folder of `claude-conversations/`.

## Language

**Sign-in code**:
What the browser gives the user to type back into Claude Code, when the page of the sign-in cannot reach it by itself.
_Avoid_: token, one-time password
