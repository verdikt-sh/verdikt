---
status: accepted
---

# 0075 — A fixed shortcut that replaces a menu role moves that role's accelerator

[ADR-0024](0024-fixed-shortcuts-are-decided-in-the-main-process.md) lets a fixed shortcut declare the menu role it replaces, but nothing read that declaration: a chord that passed the main process still reached the menu. Once ⌘W closes the tab on display, it would close a tab when the page has focus and the whole window when the terminal has focus, since the shortcut works outside the terminal only and the File menu's Close Window answers ⌘W; and Claude must keep ⌘W while it has focus.

**The menu reads the registry: a role that a shortcut which acts replaces moves to ⇧⌘W.** On macOS the File menu is written out, with Close Window on ⇧⌘W, the macOS habit when ⌘W closes a tab. ⌘W with no tab open does nothing. Close Window keeps its role, so it still asks before it closes a window where an agent works. No channel to close the window is added between the page and the main process.

Set aside: keeping the menu as it was (⌘W would close the window whenever the terminal has focus, that is nearly always on a session); closing the window on ⌘W when no tab is open (one more channel, and the registry already says the shortcut replaces the role). Accepted: a menu role's own behaviour cannot be triggered by a test, so ⇧⌘W is checked by hand; if the role ever stops honouring its accelerator, the item becomes a plain item whose click closes the window through the same question.

[ADR-0266](0266-the-user-can-change-each-shortcut-and-the-main-process-follows-the-keymap.md) moves the role only while a shortcut holds ⌘W, now that the user can change Close the tab, and drops the field of the registry that named the role.
