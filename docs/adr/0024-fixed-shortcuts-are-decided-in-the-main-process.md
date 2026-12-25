---
status: accepted
---

# 0024 — Fixed shortcuts are decided in the main process

Verdikt's fixed shortcuts must work while the terminal has focus (⌘B, ⌥⌘B, ⌘K, ⌘N, ⌘O, ⇧⌘O), and the others must reach Claude untouched when it has focus. A shortcut decided in the page comes after xterm has read the key, misses keys typed in a frame the page does not own, and needs a `when` clause per widget.

So the main process decides every chord with a modifier, in the window's `before-input-event`, which comes before the page and the menu's accelerators. A chord that acts is held back and sent to the page as `verdikt:shortcut`, with its id and the index of the chord pressed (⌘1 to ⌘9 share one id). The page tells the main process, from the trusted main frame only, whether the terminal has focus, so a shortcut that does not work in the terminal goes to Claude while it has focus. The repeats and the release of a held-back chord are held back too, and a key typed while an input method composes always passes.

Two chords stay out of the main process. Esc stays in the page: Radix dialogs, inputs and Claude all need it first. ⌘↵ stays local to the widget that has focus, which sends what it holds; the terminal keeps it.

There is one registry, `SHORTCUTS` in the SDK's `electron-bridge`, which the main process and the page both read. It declares every shortcut of Settings › Shortcuts: its label, where it is decided (`main`, `page` or `local`), whether it works in the terminal, whether it acts yet, the menu role it replaces, its chords per platform, and the characters each chord yields to. A shortcut that does not act yet passes through as if the registry did not exist.

A chord matches its modifiers exactly, then its key. Letters and the comma compare the character typed (`key`), so they follow the layout as the menu does, and fall back on the physical key (`code`) when that character is not ASCII. Digits, brackets and chords with Option compare the physical key, since AZERTY digits type `&é"'(` and Option composes another character. A conflict test replays key presses on US, AZERTY, Russian and German layouts against the menu, macOS and the terminal.

We accept two known limits: under Dvorak, ⌥⌘B follows the QWERTY position of B, and on a German keyboard `+` has the code of `]`, which [ADR-0063](0063-a-chord-yields-the-characters-it-names.md) handles.

[ADR-0132](0132-every-command-shortcut-works-while-the-terminal-has-focus.md) replaces the terminal flag of the registry and the page's focus report: every shortcut decided here now works while the terminal has focus.

[ADR-0146](0146-the-main-process-holds-the-keys-typed-after-a-shortcut-that-opens-a-field.md) holds the keys typed after a shortcut that opens a field, such as ⌘K, until the page can take them.

[ADR-0265](0265-the-user-can-change-each-shortcut-and-the-main-process-follows-the-keymap.md) lets the user change most of these chords: the registry then holds the defaults, and the main process follows the user's.
