---
status: accepted
---

# 0189 — Tabs take ⌃ chords on macOS, as browsers and editors do

Replaces the part of [ADR-0132](0132-every-command-shortcut-works-while-the-terminal-has-focus.md) that says every shortcut the main process decides is a ⌘ chord on macOS. The rest of ADR-0132 stands: each one acts wherever the focus is, and the terminal never sees it.

Going from tab to tab by the keyboard needs keys of its own, and ⌘1 to ⌘9 already go to a task. Browsers and editors give ⌃Tab and ⌃⇧Tab to the next and previous tab, and VS Code gives ⌃1 to ⌃9 to the tabs while its ⌘1 to ⌘9 go elsewhere, so a user tries these first. ⌘⇧] and ⌘⇧[ do the same as ⌃Tab and ⌃⇧Tab.

So the registry holds ⌃ chords on macOS for the tabs, and for nothing else: every other ⌃ chord belongs to the program in the terminal, which reads them as control characters. The conflict test names the shortcuts allowed one. On Linux, where a ⌘ chord already becomes a Ctrl chord ([ADR-0148](0148-on-linux-a-shortcut-is-ctrl-and-ctrl-shift-where-the-terminal-needs-ctrl.md)), going to a tab is Ctrl+Alt and a digit, since Ctrl and a digit goes to a task.

We accept that a program in the terminal no longer receives ⌃Tab, ⌃⇧Tab and ⌃1 to ⌃9: no agent binds them, and where ⌃2 to ⌃8 type a control character, another chord types the same one. We also accept that macOS keeps ⌃1 to ⌃9 to itself when Mission Control's "Switch to Desktop" shortcuts are on: Verdikt cannot know it, so Settings › Shortcuts says so in words.

[ADR-0287](0287-back-and-forward-take-control-chords-that-stay-with-the-terminal.md) gives Back and Forward a ⌃ chord each, which the terminal keeps while it has the focus.
