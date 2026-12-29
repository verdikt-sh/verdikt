---
status: accepted
---

# 0188 — A hidden tab keeps its `.html` frame alive

[ADR-0082](0082-a-hidden-tab-keeps-no-html-frame-and-a-shown-one-draws-it-again.md) mounts the frame of an `.html` document only while its tab is shown, so that its scripts stop behind another tab. The price turned out too high: each return to the tab loads the page again, and what the reader did in it, such as the screen picked in a mockup, is lost. This ADR replaces all of ADR-0082.

**The `.html` reader keeps its frame while its tab is hidden, and a page comes back as it was left, as in a browser.**

- A tab that was never shown draws no frame. From its first showing on, its frame stays mounted, hidden by React's `<Activity>`.
- At most five frames stay alive in a panel, the five shown last. The tab beyond them drops its frame and draws it again when it is shown, at the scroll position of [ADR-0083](0083-a-redrawn-html-frame-goes-back-to-the-scroll-position-it-reported.md).
- A hidden tab listens to nothing, so a frame whose handshake ([ADR-0080](0080-an-html-document-renders-in-a-sandboxed-frame-on-its-own-scheme-and-receives-its-content-by-message.md)) it would miss is dropped, and drawn when the tab is shown: one hidden before its page had loaded, one whose page loaded itself again, and one whose file changed on disk meanwhile.
- The app page tells a frame when its tab is hidden and when it is shown again. Where scroll bars are always shown, as on a Mac with a mouse, Chromium lays a hidden page out again and loses its scroll: the frame agent leaves out the scrolls of a page that is hidden or not laid out, since the page can lose its scroll before it hears that its tab is hidden, and goes back to the last one before it, by the restore of [ADR-0083](0083-a-redrawn-html-frame-goes-back-to-the-scroll-position-it-reported.md).
- The readers of a panel keep one order in the page, whatever the order of the tabs, because a browser loads a frame again when it is moved.

The scripts of a hidden page keep running, which ADR-0082 ruled out: the cap bounds what they cost, in memory and in CPU. The frame's sandbox and policy are unchanged.

Set aside: no cap (a task with many reports open would run them all); keeping the page's own state through the frame agent (the sandbox cannot know what a page's scripts hold).
