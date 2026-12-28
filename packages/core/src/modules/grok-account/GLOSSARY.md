# Grok account

Capability: signs Grok in to several accounts on one device.

`GrokAccountService.accounts()` gives the accounts of Grok, which [Account folder](../account-folder/GLOSSARY.md) keeps under `grok-accounts/` as `GROK_FOLDER_LAYOUT` says, each one a `GROK_HOME` (ADR-0334). `GrokAccountPort` runs `grok whoami`, `grok login` and `grok logout` through `ProcessService` under the owner kind `agent-account`; Grok opens the browser itself and says the link beside it. A `grok` of an added account gets the keys of the shell blank. The sandbox of Grok refuses a link for its settings, its hooks and its trusted folders: the settings are copied, and the **Trust record** of the account is merged with the one of the user's own home.

## Language

**Trust record**:
The folders the user told Grok to trust or not, each with the time of the answer; between two answers on one folder, the later one holds.
_Avoid_: allow list, permissions
