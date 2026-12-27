---
status: accepted
---

# 0063 — A chord yields the characters it names

A chord that compares the physical key ([ADR-0024](0024-fixed-shortcuts-are-decided-in-the-main-process.md)) also catches every character another layout puts on that key. On a German keyboard, `+` sits where `]` is on a US one: once ⌘] acts as Forward, it would take ⌘+ away from the menu's zoom in, which the main process sees first.

**Decision: a chord of the registry can name the characters it yields to (`yieldsTo` on `ShortcutBinding`, empty by default).** `pressMatchesBinding` refuses a press whose character is in that list, so the press goes on to the menu and macOS as if the chord did not exist. ⌘] yields `+`: on a German keyboard ⌘+ keeps zooming in, and Forward has no chord on that layout. ⌘[ is left as it is, since ⌘ü takes nothing from the menu there. The conflict test replays a German layout against the menu to hold both.

We accept that a German keyboard has no chord for Forward.

Rejected: comparing the character typed for ⌘], which breaks it on AZERTY, where `]` needs Option; leaving ⌘+ to Forward, which takes a standard zoom away from German users.

[ADR-0287](0287-back-and-forward-take-control-chords-that-stay-with-the-terminal.md) gives Forward a second chord on macOS, ⌃⇧-, which a German keyboard has.
