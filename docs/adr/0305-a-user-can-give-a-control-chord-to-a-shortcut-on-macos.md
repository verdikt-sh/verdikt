---
status: accepted
---

# 0305 — A user can give a ⌃ chord to a shortcut on macOS

Amends [ADR-0189](0189-tabs-take-control-chords-on-macos.md), which left every ⌃ chord but those of the tabs to the program in the terminal, and [ADR-0266](0266-the-user-can-change-each-shortcut-and-the-main-process-follows-the-keymap.md) on what a user can record.

Users come with ⌃ chords in their fingers, such as VS Code's ⌃- and ⌃⇧- to go back and forward, and Settings answered "Add ⌘" to each of them. A chord someone chose on purpose should act above everything, the terminal and an HTML document included.

So on macOS a recorded chord needs ⌘ or ⌃. The main process decides it like any other, so it acts wherever the focus is and nothing below sees it. The defaults do not change: ⌃ goes to the tabs alone.

Some chords stay out of reach:

- ⌃ with a letter, `[`, `]`, `\` or Space, which the terminal reads as control characters: a user who gave away ⌃C could no longer stop a program. The refusal suggests adding Shift, as on Linux.
- ⌃ with an arrow or F1 to F8, and ⌃⌥Space, which macOS takes for Mission Control, the keyboard focus and the input sources.
- A chord with ⌥ alone, since ⌥ types characters: on a French keyboard, `{` and `[` need it.

Set aside: a chord that yields to the terminal, since the same keys would then act in one place and not a click away, which ADR-0132 ended; and letting the user take ⌃C after a warning, since the loss shows only later, in a program that will not stop.

We accept that a program in the terminal loses the chord the user gave away. ⌃⇧- is the undo of readline and of Claude Code.
