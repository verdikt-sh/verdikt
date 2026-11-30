---
status: accepted
---

# 0076 — The full page is a layer over the main area, not a new layout

The panel's full page shows the file on display over everything right of the sidebar, with its tabs. The main area underneath holds the session's terminal: resizing it makes Claude redraw its whole screen, and giving its width to the reader and back on every entry and exit would do so twice each time.

**The full page is the panel laid over the main area, which stays mounted at its size and becomes inert.** The panel's `aside` takes an absolute position from the right of the sidebar to the edge of the window, above the resize handles; the main area keeps its width, cannot take the focus and keeps its own stacking context, so nothing of it shows above the layer. ⇧⌘↵, Esc, the full page button, any navigation and closing the last tab leave it; Esc pressed on the full page is claimed before the screen underneath sees it, so one Esc only leaves the full page.

Set aside: a new layout where the panel takes the main area's width (the terminal would resize and Claude redraw on each entry and exit; the design, which has no live terminal, removes the main area, and looks the same); unmounting the main area (the session's terminal would start again). Accepted: the layer covers a main area that stays mounted, so its work goes on underneath while the user reads.
