---
status: accepted
---

# 0113 — The last screen of a session is kept

[ADR-0249](0249-a-session-shows-its-conversation-however-it-was-stopped.md) also takes the screen while the program runs, keeps the one a program left as it exited, and shows the end of the conversation of a session with no screen.

A session that is off shows its last screen dimmed above the bar that says it is off. That screen lived only in the page's memory: the xterms the page keeps, at most 8, and the PTY process's screen, which is let go of once its program ends. After a relaunch of the app, or once the page let go of its xterm, a session that is off showed an empty area above its bar.

**The PTY process hands over the visible rows when the program ends.** A start that asks for it (`onLastScreen`, only a session's `claude`) has the PTY process wait until its screen has parsed the last output, take the visible rows, never the history, and post them to the host as `last-screen` before it says the program exited. The screen is let go of only once they are handed over, even when the page let go of it first. A task's shell asks for nothing and keeps nothing.

**The host keeps one row per session in the host-only table `session_screen`.** `SessionService.keepScreen` writes the session's id, its task's id and the screen, replacing the one kept before. A screen over 256 KiB keeps nothing, and the one kept before stays; a session the host does not know, or one archived, keeps nothing either. The write runs in the session's write queue, so it never races its archive, and it never throws: a failure is logged and the session ends as it would without it. It runs at every end of a session's process, at the quit of the app included, without making the end wait on it.

**The page reads it only when it has nothing of its own.** When the page shows a session that is off and keeps no xterm for it, it asks `session.lastScreen` once and writes the answer into an xterm it keeps like any other, dimmed, inert, with no cursor and aligned on the bottom. Nothing reads it at the start of the app, and a page that keeps the session's xterm never asks.

**It goes with the session's archive.** Archiving a session removes its row once the session is off; the cleaning of a task's archive removes the rows of all its sessions. A restored session therefore shows no last screen until it ends again.

The trade-off: one row of up to 256 KiB per session that is off, in exchange for a screen that survives a relaunch. Set aside: the history above the visible rows, which would make each row the size of the scrollback; a screen kept at the end of a reply rather than of the process, which would write on every reply; keeping a restored session's screen across its archive.
