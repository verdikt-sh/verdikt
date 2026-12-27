---
status: accepted
---

# 0305 — Back and Forward take ⌃ chords that stay with the terminal that has the focus

Amends [ADR-0132](0132-every-command-shortcut-works-while-the-terminal-has-focus.md) and [ADR-0189](0189-tabs-take-control-chords-on-macos.md), which give the main process every chord wherever the focus is, and ⌃ chords to the tabs alone.

Users who come from VS Code go back and forward on macOS with ⌃- and ⌃⇧-. ⌘[ and ⌘], the chords of browsers and of the Finder, stay the first ones, those the hints show. But ⌃⇧- types ⌃_, the undo of readline and of Claude Code, and many terminals send the same for ⌃-, so taking either away from the terminal would cost the user a key they use there.

**A chord of the registry can yield to the terminal (`yieldsToTerminal` on `ShortcutBinding`, false by default).** The main process lets such a chord pass, so it reaches the page as any key. The page fires the shortcut unless a terminal has the focus, which it reads from the DOM as it already does for ⌘W; the terminal sends the key to its program. ⌘[ and ⌘] still act in the terminal.

**Whatever command holds it, a ⌃ chord without ⌘ yields on macOS, ⌃Tab and ⌃⇧Tab apart.** The user can record ⌃- and ⌃⇧- for another command too ([ADR-0266](0266-the-user-can-change-each-shortcut-and-the-main-process-follows-the-keymap.md)), and Settings › Shortcuts says the terminal keeps them. ⌃1 to ⌃9 are fixed and still go to the tabs.

We accept that these two chords do nothing while a frame the page does not own, such as an HTML document, has the focus: ⌘[ and ⌘] work there.

Rejected: reporting the focus to the main process again, which ADR-0132 removed and which can be late by one key; taking the chords in the terminal too; the same chords on Linux, where Ctrl+- is the menu's zoom out and Ctrl+Shift+- the terminal's ⌃_.
