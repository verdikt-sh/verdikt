---
status: accepted
---

# 0313 — A command starts a session and types in it with no window

A session used to start when the page opened its terminal, and only the user's keys reached it. Someone who works from a terminal, or an agent that hands a part of its work to another session, has no page (issue #225). This ADR amends [ADR-0138](0138-comments-reach-the-agent-through-the-clipboard.md), which had removed every way for the host to type in a session, and [ADR-0041](0041-the-host-asks-the-main-process-for-a-folder.md), under which no path crosses the contract.

**The host starts the agent itself.** `session.start` answers at once, and the host opens a detached terminal once the worktree of the task is ready and its launch has passed, as it does for a flow step (ADR-0242). Such a terminal has no grace period: it outlives the page, and a page that opens the session takes it over. A session a flow plays is left to the flow. The exception is a step held back by a script nobody trusted: `step trust` trusts the script, then starts that session, as the page does once its question is answered. `session.startSettled` waits for the outcome, for the commands that take `--wait`.

**Three commands type in a session, each inside its queue.** `session send` writes one bracketed paste, then Enter. `session press` writes keys of a closed list. `session interrupt` writes Escape. The PTY process follows again whether the program asked for bracketed paste, and refuses a message when it did not, just before it writes: without the mode, each line of the text would be sent alone. ESC and U+009B are shown as `␛`, so a text never closes its own paste. The host first waits a few seconds for an agent that is still starting.

**A message never answers a question.** `session send` is refused, for everyone, while the session waits for an answer: its Enter would take the choice under the cursor. `session press` is the way to answer, and asks the user when an agent runs it (ADR-0312).

**An agent's message never runs at once.** Pasted at the start of a prompt, `!` runs a shell command with no permission asked and `/` runs a command of Claude Code, as tried on 2.1.358. A message of an agent that starts with either is refused. So is Shift+Tab, which changes the permission mode, and any of the three on the agent's own session. A person has all of them.

**`repo.addFolder` takes a path, from a command alone.** Someone who types a command names a folder, and has no window to pick it in. The window's door refuses the procedure, so the page still adds a repository with the folder picker, and learns no path it did not have. `repo.add` and `repo.addFolder` share what comes after the folder is known.

**The page reads again after a command wrote.** It rereads what it changes itself, and nothing told it of a change it did not make. `system.watchCommandWrites` gives a count after each command that wrote, and the page refreshes what it shows. A reread never takes back a change the page shows before the host has saved it: it waits for that change, and only for the reads that change touches. A mutation says in its `meta` what it changes and how to tell that the host saved it, as the creation of a task does, which goes on long after its row is saved. One that says nothing holds every reread until it ends, so forgetting to say so costs time and never a row.

Set aside: `session answer <choice>`, since the host reads no choice from the screen and could only press a key and hope; a start that waits for the program before it answers, which would hold a command for as long as a worktree takes to be made; and typing without the bracketed paste when the program did not ask for it.

Consequences: what a session shows is read with `session screen`, from the last screen kept, which follows the output by a second once it is quiet and by ten at most while it goes on (ADR-0257). A command that waited for a reply ends once that screen is kept.
