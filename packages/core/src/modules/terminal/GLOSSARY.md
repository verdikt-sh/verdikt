# Terminal

A terminal is how the user reads and talks to a program Verdikt runs for them, such as `claude` or a login shell. `TerminalService` opens, attaches, resizes and closes terminals, and `TerminalAggregate` holds one. The `pty` module starts and stops the program behind it. A task's terminal opens where and with what the script module says, once the task's launch has passed and only while the task is on; the place is asked again once the terminal has started, and a terminal whose task turned off meanwhile is closed. A session's terminal opens with what the session module says to start, in the place of its task, and turns its session off when its program ends, after passing its PTY's last screen for the session to keep (ADR-0113). Closing a session's terminal gives its session no exit, so it never fails, unless the close found its program already ended. `PasteIntoSessionCommand` types a text into the prompt of a session's live program, whether a page shows its terminal or not, through the session module's checks and the PTY process's bracketed paste (ADR-0086).

## Language

**Terminal**:
A program running in a pseudo-terminal of the user's machine, which the page sees as a screen it reads and types into.
_Avoid_: session, pane, tty, console

**Program**:
What a terminal runs, named from the host's list and never given as a command line: `claude`, or `shell`, the user's login shell, which in a task terminal the page calls the task's shell.
_Avoid_: binary, executable

**Task terminal**:
A terminal that belongs to a task and runs in its worktree, with its ports, among the task's own processes.
_Avoid_: worktree terminal, task console

**Session terminal**:
A terminal that runs the `claude` of one session, in its task's worktree.
_Avoid_: agent terminal, claude terminal

**Terminal port**:
The message port that belongs to one terminal, created by the page and kept outside oRPC (ADR-0009).
_Avoid_: stream, data channel, pipe, socket

**Acknowledgement**:
The count of output characters the page has read since its terminal port opened, which lets the PTY process send more.
_Avoid_: ack, credit, receipt

**Hidden terminal**:
A terminal the page is not showing, which is sent nothing until the page shows it again. Its program keeps running, and the PTY process keeps its screen.
_Avoid_: background terminal, sleeping terminal, parked terminal

**Snapshot**:
The whole screen of a terminal, history and the mouse and cursor modes its program set included, that the PTY process sends when the page shows it.
_Avoid_: dump, screen dump, serialization

**Detached terminal**:
A terminal whose page went away without closing it, after a reload or a crash. Its program keeps running and the PTY process keeps its screen until a page attaches to it or its grace period ends; a program that ends meanwhile leaves its final screen until then.
_Avoid_: orphan terminal, disconnected terminal, dangling terminal

**Attach**:
To give a terminal a new terminal port, replacing any it had, which it answers with a snapshot and then the live output, or, if its program ended while it was detached, with its final screen and its exit.
_Avoid_: reconnect, reopen, rebind

**Grace period**:
How long a detached terminal waits for a page to attach to it before its program is reaped.
_Avoid_: linger time, keep-alive

**Gone terminal**:
A terminal that was closed, or whose program ended, and that no page can attach to again.
_Avoid_: dead terminal, stale terminal

**Link card**:
The card the page shows over a link of a terminal while the pointer is on it, naming where the link goes before the user opens it.
_Avoid_: link tooltip, link preview, hover card

**Session paste**:
A text typed into the prompt of a session's program as one bracketed paste, which the user sends themselves.
_Avoid_: send to agent, inject, submit

**Path link**:
A path of a file in the task's worktree that a terminal shows as a link (ADR-0130).
_Avoid_: file link, file reference

**Terminal find**:
The search of the text a terminal holds, which for a full-screen program is only its screen (ADR-0132).
_Avoid_: terminal search
