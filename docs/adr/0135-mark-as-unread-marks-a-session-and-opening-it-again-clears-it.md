---
status: accepted
---

# 0135 — Mark as unread marks a session, and opening it again clears it

[ADR-0068](0068-the-unread-mark-stands-beside-the-session-status.md) let a task row run "Mark as unread", which marked the session on screen, and kept the mark of the session on screen until the user left it and came back. A user who marked a session by mistake, or who read it and came back to its row, had to go elsewhere and return to clear it.

**It marks a session, never a task.** The sidebar offers it, and U runs it, on a session row only, and ⌘K offers it for the session on screen only. A task row, whose sessions may each need something else, has none.

**Opening the session on screen again clears it.** A click or ↵ on its row in the sidebar, or choosing it in ⌘K, sends a view of the session on screen with `opened` true, as going to it from elsewhere does. Focusing its terminal, the window's focus coming back and a reload still open nothing.

This amends the sections "The page decides what is shown, in one place" and "What clears it" of ADR-0068; the rest stands, and ADR-0068 stays `accepted`.
