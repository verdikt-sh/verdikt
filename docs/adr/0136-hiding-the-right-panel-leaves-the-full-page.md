---
status: accepted
---

# 0136 — Hiding the right panel leaves the full page

[ADR-0076](0076-the-full-page-is-a-layer-over-the-main-area-not-a-new-layout.md) lists what leaves the full page: ⇧⌘↵, Esc, the full page button, any navigation and closing the last tab. The "Hide right panel" button was hidden there, and ⌥⌘B folded the panel underneath while the full page stayed on screen.

**Hiding the right panel leaves the full page and folds the panel.** Its button stays in the full page, at the same place as beside the main area, and it and ⌥⌘B both leave the full page and fold the panel in one step.

This amends the list of exits in ADR-0076; the rest stands, and ADR-0076 stays `accepted`.
