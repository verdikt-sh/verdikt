# Codex account

Capability: signs Codex in to several accounts on one device.

`CodexAccountService.accounts()` gives the accounts of Codex, which [Account folder](../account-folder/GLOSSARY.md) keeps under `codex-accounts/` as `CODEX_FOLDER_LAYOUT` says, each one a `CODEX_HOME` (ADR-0334). `CodexAccountPort` asks `codex app-server` who is signed in and for the link of a sign-in, which it follows to its end, and runs `codex logout`, all through `ProcessService` under the owner kind `agent-account`. A `codex` of an added account gets the tokens of the shell that win over its sign-in blank. A **Workload identity** cannot be blanked, and neither can a provider the shared settings name: with one of them, an added account counts as signed out.

## Language

**Workload identity**:
A sign-in Codex takes from variables of the shell on a machine that has one, before the sign-in of any account.
_Avoid_: service account, federation
