---
status: accepted
---

# 0132 — Every ⌘ shortcut works while the terminal has focus

Replaces the part of [ADR-0024](0024-fixed-shortcuts-are-decided-in-the-main-process.md) that let a shortcut declare whether it works in the terminal, and the focus report the page sent the main process for it. The rest of ADR-0024 stands.

Six shortcuts worked in the terminal and the others went to Claude, so the same chord did one thing in the reader and another a click away. Users could not tell which list a chord was on, and ⇧⌘↵ sent the prompt as an Enter when they meant to show a file full page. Claude Code binds no ⌘ chord: a terminal app never receives ⌘, it only gets the characters a chord types.

So there is one rule: every shortcut the main process decides, all of them ⌘ chords, acts wherever the focus is, and the terminal never sees it. The registry loses its terminal flag and the page no longer tells the main process where the focus is. Esc, ⌘↵ and the plain keys (such as U, Mark as unread) stay where they are decided today, so they reach Claude when it has focus.

Two shortcuts read the focus in the page, from the DOM, when they arrive:

- ⌘W does nothing while a terminal has focus, so a user typing in Claude never closes a tab they cannot see.
- ⌘F finds in the terminal that has focus, and in the document elsewhere. The terminal's find uses xterm's search addon, as iTerm and VS Code do: it searches the terminal's buffer, which for a full-screen program such as Claude is only the screen on display, and highlights each match. Its bar is the reader's find bar, under its own label.

We accept that a program in the terminal can no longer take any ⌘ chord, and that the terminal's find does not see what a full-screen program has scrolled off its own screen.

[ADR-0189](0189-tabs-take-control-chords-on-macos.md) adds ⌃ chords on macOS, for the tabs only.

[ADR-0305](0305-back-and-forward-take-control-chords-that-stay-with-the-terminal.md) adds two ⌃ chords on macOS that stay with the terminal while it has the focus.
