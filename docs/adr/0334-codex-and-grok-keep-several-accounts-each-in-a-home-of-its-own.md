---
status: accepted
---

# 0334 — Codex and Grok keep several accounts, each in a home of its own

[ADR-0298](0298-each-space-has-its-own-agent-account-and-conversations-stay-with-the-account.md) gave each space an account, for Claude Code alone, and said another agent would need only its adapter. Codex and Grok now keep several accounts the same way, and this says what they needed beyond the adapter. **It partly replaces** ADR-0298: Claude Code is no longer the only adapter, and there is one own account for each agent. The rest of it holds for the three.

**An account is a home the agent is pointed at.** `CODEX_HOME` and `GROK_HOME` do for Codex and Grok what `CLAUDE_CONFIG_DIR` does for Claude Code: the sign-in lives in the folder, in a file or, for Codex, in a keychain entry named after the path of the folder. Verdikt never reads, copies or stores it. The technical module `account-folder` holds the one implementation of what is delicate, the folder it refuses, the links, the removal, the conversations kept apart, and each agent gives it a **Folder layout** and the program that signs in: `claude-account`, `codex-account` and `grok-account` say what differs and nothing else.

**The agent of the account picks the adapter.** `ACCOUNT_PROVIDERS` maps each agent whose description offers accounts to its adapter, and the record it is built from, `ACCOUNTS` in the agent account module, does not compile when an agent that offers accounts is missing. The own account of Codex and of Grok is named `own-codex` and `own-grok`, that of Claude Code stays `own`, the name rows already hold, so no migration is needed: the tables have named the agent since ADR-0298. Everything that was asked of the accounts is asked of those of one agent, so a second account of Codex asks nothing of a session of Claude Code.

**What is shared is linked, unless the agent refuses a link.** Codex reads every shared item through a link, and writes its settings through it. The sandbox of Grok refuses a link for its settings, its hooks and its trusted folders. Its settings are therefore copied, again each time the user's own change, so a change made from a session on an added account stays on that account; the folder of hooks is named by its real path; and the folders the user trusts are merged at each start, the later answer winning, so a folder the user comes to refuse is refused on every account; an answer the user erases from the file of Grok stays on the accounts that took it.

**An outside sign-in is blanked where that is safe, and stops the account where it is not.** The shell can hold a token that wins over the sign-in of an account. `CODEX_ACCESS_TOKEN` and `CODEX_API_KEY`, and the keys Grok reads, are given blank to an added account. The variables of a workload identity make Codex fail when they are blank, and a model provider named in the shared settings needs no account at all: with either, an added account of Codex counts as signed out, and its sessions wait rather than run on something else.

**The port says who opens the browser.** Codex gives the link of its sign-in and opens nothing, so the page opens it; Grok opens the browser itself and only says the link, so the page must not open it a second time. A link says `opened`, and has no manual address when the agent takes no code, where the page offers none.

**A conversation travels as its agent keeps it.** Which file and which folders make a conversation is the agent's to say, `carriedTo` on its conversation: one dated file for Codex, a file and the folder of the session for Grok. The store carries them with the rules of ADR-0298. Reading the end of a run, a refusal, a notice, a printed report and the tokens each take the account or the folders of the accounts, where they read the user's own home before.

**The MCP servers of a step of Grok stay in the user's own home**, whatever the account: the user trusts that one folder once ([ADR-0329](0329-a-step-hands-its-servers-and-its-conversation-to-every-agent.md)), and a conversation that changes account finds its servers again.

The page lists every account in one section, each under its agent, and shows the account of each space only for an agent that has several. With one account for each agent, a start is exactly what it was.

Consequences: an agent that keeps its sign-in in a folder needs a layout and a program, and one that does not needs its own adapter behind the same port. Lists of models, of skills and of what a project trusts are still read in the user's own home, since Verdikt shows one list for each agent. Codex 0.180 holds, turned off, a check that would refuse to resume a conversation on another account than its own; were Codex to turn it on, a session whose space changed account would have to start a new conversation. Codex writes each of its subagents in a file of its own, which stays on the account it was written on: the conversation goes on without them, and what they had not told of their tokens is not counted.

Set aside: one home whose sign-in file Verdikt swaps before each start, which would have it handle secrets and let two sessions race; the profiles of Codex, which share one sign-in; a copy of the whole home, whose settings would drift apart at the first change; a link for everything, which stops the sandbox of Grok from starting.
