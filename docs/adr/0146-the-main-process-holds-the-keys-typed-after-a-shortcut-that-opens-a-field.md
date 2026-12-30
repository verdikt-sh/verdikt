---
status: accepted
---

# 0146 — The main process holds the keys typed after a shortcut that opens a field

Extends [ADR-0024](0024-fixed-shortcuts-are-decided-in-the-main-process.md); the rest of it stands.

A shortcut reaches the page as a message, after the keys that follow it. The renderer handles those keys at once, so a query typed right after ⌘K went to the terminal or the page behind the menu, and the menu's field opened empty or with only its last letters.

So a shortcut in the registry can declare `holdsTyping`, and ⌘K does. Once the main process sends it, it holds back every key that follows, in order, until the page says, from the trusted main frame only, that it can take them (`verdikt:typing-ready`). The command menu says so when its field gets the focus, and when it closes. The main process then replays the held keys into the page with `sendInputEvent`, a typed character as its press, its character and its release. A key typed while an input method composes still passes, and the held keys are dropped when the page navigates or its renderer goes.

The page never waits for the main process: the menu opens as fast as before, and the keys arrive once its field can take them.

We accept that the keys wait up to one second when the page never says it is ready, then go wherever the focus is, and that a key the main process cannot name to `sendInputEvent`, such as a dead key, is dropped while it holds.

[ADR-0339](0339-a-page-ends-the-hold-of-the-keys-it-names.md) numbers each hold, and the page names the one it ends.
