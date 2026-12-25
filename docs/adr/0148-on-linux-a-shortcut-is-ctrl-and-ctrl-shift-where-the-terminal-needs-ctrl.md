---
status: accepted
---

# 0148 — On Linux a shortcut is Ctrl, and Ctrl+Shift where the terminal needs Ctrl

ADR-0024 gave every fixed shortcut its chords per platform, and declared only macOS's: on Linux every shortcut was gone, from the main process, the page and the hints. Linux has no ⌘: GNOME keeps the Super key for itself, and Ctrl is what every Linux app uses. But Ctrl and a letter is a control character the terminal needs (Ctrl+K kills the line, Ctrl+W the word, Ctrl+[ is Esc), and since ADR-0132 every shortcut the main process decides works while the terminal has focus, so a plain Ctrl chord would take the key from the shell.

**A Linux chord is the macOS chord with Ctrl for ⌘, unless that takes a key the terminal needs.** `bindingsOn` derives the Linux chords from the macOS ones, swapping ⌘ for Ctrl, and a shortcut whose derived chord the terminal needs declares its own `linux` chords instead, with Shift added: Ctrl+Shift+K, N, B, O, F, W, [ and ]. Two chords move further: opening the task's folder takes Ctrl+Alt+O, since Ctrl+Shift+O opens it in the first item of Open in, and copying the open file's contents takes Ctrl+Alt+Shift+C, since Ctrl+Shift+C copies in the terminal. A chord keeps one meaning wherever the focus is, as GNOME Terminal and VS Code do with Ctrl+Shift, so the user learns one chord, not one per pane. The conflict test replays the Linux chords on US, AZERTY and Russian layouts against the Linux menu, GNOME's own chords and the terminal's.

**The terminal copies and pastes with Ctrl+Shift+C and Ctrl+Shift+V.** On Linux the page sees a key before the menu, and the menu acts only on a key the page leaves alone, so xterm keeps Ctrl+C for the shell. Chromium already pastes on Ctrl+Shift+V; the terminal's key handler copies the selection on Ctrl+Shift+C. Both are `local` shortcuts of the registry, shown in Settings on Linux; macOS declares no chord for them, since its Edit menu copies and pastes with ⌘C and ⌘V.

**Close Window moves to Ctrl+Shift+Q.** On Linux the Window menu closes the window on Ctrl+W, and closing the last window quits the app, so Ctrl+W outside the terminal, which closes a tab in every Linux browser, would quit Verdikt. While Ctrl+Shift+W closes the tab, Close Window takes Ctrl+Shift+Q, as in GNOME Terminal, the way macOS moves it to ⇧⌘W.

The hints spell a Linux chord in words, `Ctrl+Shift+K`, where macOS shows glyphs, `⇧⌘K`.

Rejected: plain Ctrl chords, which take Ctrl+K, Ctrl+W and Ctrl+[ from the shell; Ctrl outside the terminal and Ctrl+Shift inside it, which gives a shortcut two chords and depends on where the focus is; and the Super key, which GNOME keeps for its own shortcuts.

[ADR-0265](0265-the-user-can-change-each-shortcut-and-the-main-process-follows-the-keymap.md) keeps these chords as the defaults, and refuses the user a chord the terminal needs.
