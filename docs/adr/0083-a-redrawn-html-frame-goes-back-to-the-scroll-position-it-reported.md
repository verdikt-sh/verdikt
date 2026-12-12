---
status: accepted
---

# 0083 — A redrawn `.html` frame goes back to the scroll position it reported

[ADR-0082](0082-a-hidden-tab-keeps-no-html-frame-and-a-shown-one-draws-it-again.md) says that a frame drawn again starts at the top of the report, and sets aside saving and restoring the scroll because "the sandbox gives the page no access to the frame's document". That reasoning missed that the frame agent of [ADR-0080](0080-an-html-document-renders-in-a-sandboxed-frame-on-its-own-scheme-and-receives-its-content-by-message.md) runs inside the frame and can speak to the app page by message. This ADR replaces the sentence "its scroll returns to the top" and the last set-aside option of ADR-0082, whose rest [ADR-0188](0188-a-hidden-tab-keeps-its-html-frame-alive.md) has since replaced.

**The frame agent reports where the document is scrolled, and the app page gives it back when the frame is drawn again.**

- The agent listens, passively, to the document's scroll and sends `{ type: "scrolled", x, y }` at most once per animation frame. Nothing runs at rest.
- The app page keeps the last position in memory, per tab and per document fingerprint (the `html-scroll` store of the reader). Nothing is kept in the URL or across a restart. The page accepts a position only from its own frame, and clamps it: finite, rounded, between 0 and 10,000,000.
- When a frame is drawn again for the same fingerprint (tab shown again, Rendered after Source, full page after panel or back), the position travels inside the injected agent. After the page has loaded, the agent scrolls there as soon as the document is long enough, watching its size with a `ResizeObserver` for a report whose scripts build content late, and goes as far as the page allows after 3 seconds. It stops on the first wheel, key, pointer or touch input of the reader, and reports nothing while it restores.
- When the file changed on disk, the fingerprint differs: the position is forgotten and the frame draws the report from the top.

The report's own state (what its scripts built or the reader toggled) is lost when its frame is drawn again; only the scroll comes back. The frame's sandbox and policy are unchanged: the position is a number in a message, and a report's script that posts a false one only moves its own scroll.
