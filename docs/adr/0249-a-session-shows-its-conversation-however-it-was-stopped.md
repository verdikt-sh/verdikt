---
status: accepted
---

# 0249 — A session shows its conversation however it was stopped

[ADR-0113](0113-the-last-screen-of-a-session-is-kept.md) keeps the visible rows of a session when its program ends, so that a session that is off shows them after a relaunch. Two things emptied that screen. Claude Code now draws in the terminal's alternate screen and leaves it as it exits: what is visible once it ended is the blank screen behind, which is what was kept, and what the page's own xterm showed. And a host that is killed never sees the program end, so nothing was kept. A session that is off read as a black area. This ADR amends ADR-0113 on when the screen is taken and what is shown without one; the rest stays.

**What the program drew before it left the alternate screen is its last screen.** The PTY process takes the alternate screen at the moment the program leaves it, and hands it over at the end, with what the program said afterwards below it, such as why it crashed. It is forgotten when the program enters the alternate screen again. The page does the same with the xterm it keeps: once the session is shown as off, that screen is put back. How to resume the session, which Claude Code prints as it exits, is left out when it is all the program said: the page resumes it with a click. A blank screen is never handed over, so it never replaces the one kept before.

**A session that wakes keeps its conversation on screen until its program draws.** The resumed program takes a second or two to draw, over a terminal emptied for it. The page sets the last screen aside and shows it over the new terminal, dimmed, with "Waking…", until that terminal has something on it, its program ends, or ten seconds pass.

**The screen is also handed over while the program runs.** Once its output has been quiet for a second, and every ten seconds at the latest while it never is, the PTY process hands over the screen if it changed, over the same `last-screen` message and into the same row. A kill of the app, a crash or a power cut loses ten seconds of screen at most. Nothing is written while nothing changes on the screen.

**A session with no screen shows the end of its conversation.** A session stopped before this change, or restored from the archive, has a conversation and no screen. `session.lastScreen` then reads the last MiB of its **Conversation file**, and gives the last 40 messages, the user's and the agent's texts alone, written as terminal rows with no control sequence of theirs. Nothing is started to show it, and nothing is stored: the next start of the session keeps a real screen.

Set aside: starting `claude --resume` to draw the conversation, which runs an agent nobody asked for; reading the conversation always, in place of the screen, which would lose the look of the terminal the user left; keeping the scrollback, as in ADR-0113.
