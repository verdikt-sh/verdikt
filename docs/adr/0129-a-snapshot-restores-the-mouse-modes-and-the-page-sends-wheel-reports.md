---
status: accepted
---

# 0129 — A snapshot restores the mouse modes, and the page sends the wheel reports

Adds to [ADR-0012](0012-a-hidden-terminal-keeps-its-screen-in-the-pty-process.md), which otherwise stands.

A full-screen program such as Claude Code asks for mouse reports in the SGR format (`?1006h`) and scrolls its own screen on each wheel report. `@xterm/addon-serialize` 0.14.0 writes back which mouse events a program asked for (`?1000h` to `?1003h`) but not their format, nor a hidden cursor (`?25l`). A snapshot follows a full reset, so after a session was left and shown again the page sent the wheel in the old X10 format, which the program does not read, and drew a cursor the program had hidden.

So the PTY process's screen also tracks `?1006`, `?1016` and `?25` from the sequences it parses, without taking them from xterm, forgets them on a full reset (`ESC c`) or a soft reset (`CSI ! p`), and ends each snapshot with `?1006h`, `?1016h` and `?25l` when they are set.

xterm 6.0 sends one report per wheel event for a small trackpad gesture, so scrolling a full-screen program was about three times slower than scrolling the history. While a program asks for SGR reports and the wheel comes without a modifier, the page now adds up the pixels of each wheel event itself and sends the program one report per line they make, at the cell under the pointer; a change of direction starts the count again. A modifier, or a program that asked for no mouse events, only X10 clicks or reports in pixels (`?1016h`), leaves the wheel to xterm.

We accept a second, small parser hook beside xterm's own in both the PTY process and the page, and that a mode the page tracks is lost if a program sets it in a way neither parser sees.
