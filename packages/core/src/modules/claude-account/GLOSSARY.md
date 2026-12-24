# Claude account

Claude account is how the host holds several Claude Code sign-ins on this device, each in a Claude Code config folder of its own, and reads which of them are signed in.

`ClaudeAccountService` lists, adds, renames and removes the accounts, and lists the **Default account** first; the `claude_account` host table keeps their names, the last e-mail and plan read, and when they were added, and never reaches the server (ADR-0260). Each **Account folder** sits under `claude-accounts/` beside the host's database, named after the account's id. `AccountFolderService` holds its rules (ADR-0260): `placeOf` decides whether a path is an account's folder, `prepare` makes it and seeds its `.claude.json` from Claude Code's own, and `prepare` and `linked` link each **Shared item** of **Claude Code's own folder**, which `ShellEnvironmentService.claudeCodeFolder` names. `AccountFolderPort` only reads and writes the disk: `NodeAccountFolderAdapter` on the file system, `InMemoryAccountFolderAdapter` in memory for the tests. `ClaudeAuthPort` reads the sign-in of an **Account folder** with `claude auth status --json`, run through `ProcessService` under the owner kind `claude-account`; `FakeClaudeAuthAdapter` answers from a table. A **Sign-in** runs `claude auth login` in the **Account folder** with `BROWSER` pointed at a small link recorder the node adapter writes once under `claude-accounts/.sign-in/`; it hands over the link claude gives the recorder and the manual link it prints, writes a pasted code to its input, and is reaped after ten minutes. `SignInService` keeps one run per account in memory, replays its last change to a late watcher, and lets a second start cancel the first; `ClaudeAccountService` reads the folder once claude exits 0 and keeps the e-mail and plan it shows. A failed or cancelled **Sign-in** keeps the account, signed out. The **Default account** is never read, so the decision of ADR-0027 stays whole. `ClaudeAccountResolverService` asks each source registered under `ACCOUNT_CHOICE_SOURCES` for its **Account choice** and keeps the first one in **Choice level** order; `ClaudeAccountService.startingAccount` turns it into the environment of a session's start, handing the accepted account to its caller before it answers so the session counts as starting on it, the account folder as `CLAUDE_CONFIG_DIR`, or refuses an account removed or signed out with `CLAUDE_ACCOUNT.UNAVAILABLE`. Removing a **Claude account** refuses every start, every new **Sign-in** and every rename of it while it runs (a sign-in or a rename as `CLAUDE_ACCOUNT.NOT_FOUND`), and a second removal of it joins the first; it first waits for the starts, sign-ins and status reads already at work in the **Account folder** (a list shows the account `unknown` without reading it while the removal runs), then cancels its **Sign-in**, turns off its sessions through the `SessionsOnAccount` port the session module registers, runs `claude auth logout` in its **Account folder**, then has `NodeAccountFolderAdapter.removeFolder` move the folder aside and delete it without following any **Shared item** link, and last its row.

## Language

**Claude account**:
One sign-in to Claude that Verdikt holds on this device, kept in its own **Account folder**, with a name the user gives it.
_Avoid_: Claude profile, Claude login

**Default account**:
The sign-in Claude Code has without Verdikt, the one held in **Claude Code's own folder** rather than by a **Claude account**.
_Avoid_: main account, primary account

**Account folder**:
The Claude Code config folder that holds one **Claude account**, its sign-in kept apart from every other account's.
_Avoid_: profile folder, account directory

**Claude Code's own folder**:
The Claude Code config folder the user has without Verdikt, which holds the **Default account** and every **Shared item**.
_Avoid_: home claude folder, global config

**Sign-in**:
The attempt to sign one **Claude account** in, from its start until it is signed in, failed or cancelled.
_Avoid_: login flow, auth session

**Shared item**:
A part of **Claude Code's own folder**, such as its settings, skills or conversations, that every **Claude account** uses as one rather than as a copy of its own.
_Avoid_: shared file, common item

**Account choice**:
The account one **Choice level** picks for a start: an added **Claude account**, the **Default account**, or nothing.
_Avoid_: account selection, account preference

**Choice level**:
Where an **Account choice** comes from, asked in order: session, task, space, then default.
_Avoid_: account scope, priority
