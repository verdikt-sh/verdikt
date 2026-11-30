---
status: accepted
---

# 0137 — The header clears the window controls by the live sidebar width

On macOS the window hides its title bar, and its three controls sit over the top left corner of the page. The main header moved its title clear of them when the sidebar was folded, but it learned the fold from `onLayoutChanged`, which react-resizable-panels calls only at the end of a gesture: while a drag folded the sidebar, the title ran under the controls until the pointer was released. In full screen macOS hides the controls, and the room kept for them was empty.

**The room comes from CSS, measured live.** The shell sets two variables on its root: `--sidebar-width`, which `onLayoutChange` updates at each frame of a gesture, and `--window-controls-inset`, 84px on macOS and 0 elsewhere, from the pure `headerInset()`. The main header, and the right panel in full page, pad their left side by `max(their own padding, inset − sidebar width)`, so no frame can put their content under the controls. The sidebar header pads by the inset. Whether the header shows "Show sidebar" also follows the live width, not the end of the gesture.

**Full screen reaches the page through the desktop bridge.** The main process relays the window's `enter-full-screen` and `leave-full-screen`, and its state at each load of the page, on `verdikt:full-screen`; the preload passes it on, and `ElectronHostConnection` keeps the last value behind `fullScreen()` and `onFullScreenChange()`. In full screen `headerInset()` gives 0. Outside the desktop app the page never hears it and keeps no room.

Rejected: reading the fold at the end of the gesture, which is what left the title under the controls; a fixed padding while the sidebar is folded, which jumps at the fold and keeps empty room in full screen; asking the host over oRPC, a network round trip for a state of the window the main process already holds.
