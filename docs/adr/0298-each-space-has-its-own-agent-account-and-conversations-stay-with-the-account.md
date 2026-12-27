---
status: accepted
---

# 0298 — Each space has its own agent account, and conversations stay with the account

People work for themselves and for one or more organisations on the same device, often with one Claude account for each. Until now every `claude` Verdikt started ran on the account the terminal is signed in with. A device now keeps as many **Agent accounts** as the user wants, each **Space**, Personal or an organisation, has one per **Agent provider**, and a session starts with the account of the space its task is in, not of the space on screen. No account is asked at launch.

**The model names no provider.** The `agent-account` module holds the accounts, the account of each space, which one a start takes and what a start waits for. What an account is for one provider sits behind `AccountProviderPort`: its state, its sign-in and removal, the environment its agent runs with and where its conversations are. Claude Code is its only adapter, over the technical module `claude-account`. Another provider arrives as an adapter; an agent provider port, when there is one, can hand this one out. Codex keeps the terminal's sign-in until then, and the page does not list it.

**An account is a folder `CLAUDE_CONFIG_DIR` points at.** It is made under `claude-accounts/` beside the host's database, and Claude Code signs in, out and says who it is there with its own `claude auth` commands: Verdikt never reads, copies or stores a credential. The environment of an added account also blanks the API keys and tokens the shell may hold, which would otherwise win over the account. Settings, `CLAUDE.md`, rules, skills, agents, commands, plugins, themes and key bindings are links to Claude Code's own folder, so they stay shared. The **Own account**, the one of the terminal, has no folder and gets no variable: with one account a start is exactly what it was, and no state is read.

**Conversations are not shared.** Each added account writes its conversations in a folder of its own, outside its account folder, so removing the account deletes none. When a session starts on another account than the one its conversation file is under, because its task moved, the account of its space changed or its step resumes the conversation of a session of another account, the host copies the file and the folder beside it to the account it starts on, then resumes it there. The source stays. A conversation file only grows, so the longer of two copies wins, which brings back what was said when a space returns to an account it had. `SessionConversationService` accepts the files under the folder of the account the session started on, and keeps its copies as before ([ADR-0057](0057-the-host-keeps-a-copy-of-each-conversation.md)).

**A start waits, it never falls back.** A session whose account is signed out, or whose space has no account yet, waits inside its start on the host, and goes on by itself once the account can be used. Pages, hidden sessions and flow steps wait the same way. Turning the session off, or closing its terminal, ends the wait. A state that cannot be read does not hold a start. A short title or a problem report asks nothing of Claude when its account cannot be used: a text is not worth spending another account's use.

**Changing the account of a space with sessions running is answered once.** Keep them, and each takes the new account at its next start; restart them now, each resuming its conversation; or decide session by session, where keeping the old account holds for the resumes too. The host restarts a session itself, in a detached terminal the page takes over ([ADR-0242](0242-the-host-starts-the-session-of-a-flow-step-and-keeps-it-without-a-page.md)), so sessions no page shows restart as well. **A session playing a running flow step is left out of the last two**, since turning it off fails its step: it ends on its account, and the next step starts on the new one.

**A second account changes nothing by itself.** Adding it writes the own account down for the spaces already there. An organisation joined afterwards has no account, and its first start asks for one. Leaving an organisation forgets its choice. Removing an account turns off its sessions, signs it out, deletes its folder, and its spaces ask again.

**It all stays on the device.** The three tables are the host's only, and no server learns which account works where.

The trade-off: a conversation carried to another account exists twice on the disk, and the prompt history of Claude Code is no longer one list.

Set aside: one shared `projects` folder for all accounts, which lets the `/resume` list of one employer's account show what was said for another; an account for each task or each session, a choice to make at every launch; keeping tokens in Verdikt and passing them to `claude`, which would make Verdikt hold secrets Claude Code already keeps; falling back on the terminal's account, which would quietly send an organisation's code through a personal one.
