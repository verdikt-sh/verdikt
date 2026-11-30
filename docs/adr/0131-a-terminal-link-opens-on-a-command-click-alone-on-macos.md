---
status: accepted
---

# 0131 — A terminal link opens on a ⌘-click alone on macOS

Replaces, in [ADR-0065](0065-terminal-links-come-from-our-own-providers.md), the Ctrl-click that opened a link on macOS too. The rest of ADR-0065 stands.

On macOS a Ctrl-click is the secondary click: it opens a context menu in every app, so opening a link on it surprises the user who meant to right-click. A web link or a path link now opens on a ⌘-click alone on macOS, and on a Ctrl-click alone elsewhere, as before.
