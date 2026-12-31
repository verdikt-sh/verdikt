---
status: proposed
---

# 0350 — A session the page makes starts without its page

The page of a session opened its terminal, and nothing else started its `claude` ([ADR-0052](0052-a-session-is-a-host-row-started-through-the-terminal-door.md)). A user who launches a task and goes to another page while its worktree is made or its `launch.sh` runs came back to an agent that had never started. The host already starts a session with no page for a flow step ([ADR-0242](0242-the-host-starts-the-session-of-a-flow-step-and-keeps-it-without-a-page.md)) and for a command ([ADR-0313](0313-a-command-starts-a-session-and-types-in-it-with-no-window.md)), so only what the user launches in the window still needed its page.

This ADR amends ADR-0052, whose "the page still opens the terminal once `launch` passed" is no longer the only way for a session the page makes, and ADR-0313, whose `session.start` was for commands alone.

**The page asks the host to start each session it makes.** Once the host has made the session of a New task, of a New session, of a task picked up from a member, or of a conversation about a flow or a tool, the page calls `session.start`, wherever the user is by then. The host waits for the worktree and for the launch as it does for a command. It runs no script itself, so a script nobody trusted holds the start until the user answers.

**The page still opens the terminal of the session it shows.** Whichever of the two comes first, one `claude` runs: the page takes over the terminal the host started, or the host finds the one the page opened. A start the host could not make is asked again by the page once the user opens the session, and says there why it failed.

**Such a session still ends with the window.** The host tells the window from a command by who calls. A session a command starts outlives every window; one the page makes is closed when the window closes, as ADR-0013 says for any session, and a start still waiting for its launch then is dropped. So is one the host reads once the window is gone: nothing would close its agent. An agent closed while it was still starting did not have its prompt, so its next start gives it. Once a page took it over, it follows the page like any other terminal. A command that starts the same session keeps it past the window.

Resuming a session is left to its page: the page opens it at the size of its kept screen, which the host does not know, and a conversation printed again at 80 columns stays so in its history.

Set aside: starting the session in `task.create` itself, since the task module would then depend on the terminal module, which depends on it; an event the terminal module would react to, which would also start the sessions of commands that ask for their own start; and a page kept mounted behind the others, which a reload loses.

Consequences: an agent nobody has looked at yet draws its screen at 80 by 24, and draws it again at the size of the page that opens it, as for a flow step. It also takes one of the 64 terminals as soon as its launch passed, and no longer only once its page is seen.
