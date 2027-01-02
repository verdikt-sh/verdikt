# Terminal

A terminal is how the user reads and talks to a program Verdikt runs for them, such as `claude` or a login shell. `TerminalService` opens, attaches, resizes and closes terminals, and `TerminalAggregate` holds one. The `pty` module starts and stops the program behind it. A task's terminal opens where and with what the script module says, once the task's launch has passed and only while the task is on; the place is asked again once the terminal has started, and a terminal whose task turned off meanwhile is closed. A session's terminal opens with what the session module says to start, in the place of its task, and turns its session off when its program ends, after passing its PTY's last screen, as it did while it ran, for the session to keep (ADR-0113, ADR-0257). `StepTerminalService` starts the session of a flow step in a detached terminal, with no page, once the worktree of its task is ready and its launch has passed, and fails the step through `FlowService.stepFailed` when that session cannot start (ADR-0242). `SessionRestartService` starts a session again the same way when it changes agent account: turned off, its terminal closed, then on in a detached terminal, never one that plays a running flow step (ADR-0298). `DetachedStartService` starts in the same way the session a command starts or turns on, and the one the page makes, so that its agent starts even when the user has left its page (ADR-0350), and `SessionTypingService` types in the terminal of a session for the commands that send a message, press keys or interrupt (ADR-0313). Closing a session's terminal gives its session no exit, so it never fails, unless the close found its program already ended.

`TaskCommandService` names the **Foreground command** of each shell of a task, which the page tells before the files of the task change (ADR-0285).

## Language

**Terminal**:
A program running in a pseudo-terminal of the user's machine, which the page sees as a screen it reads and types into.
_Avoid_: session, pane, tty, console

**Program**:
What a terminal runs, named from the host's list and never given as a command line: `agent`, the agent of its session, or `shell`, the user's login shell, which in a task terminal the page calls the task's shell.
_Avoid_: binary, executable

**Task terminal**:
A terminal that belongs to a task and runs in its worktree, with its ports, among the task's own processes.
_Avoid_: worktree terminal, task console

**Session terminal**:
A terminal that runs the `claude` of one session, in its task's worktree.
_Avoid_: agent terminal, claude terminal

**Foreground command**:
The command that holds the shell of a task terminal, such as `pnpm dev`, until it ends and the shell waits for the user again. A shell that waits has none.
_Avoid_: running program, busy terminal, job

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
A terminal no page is attached to: its page went away without closing it, or the host started it, for a flow step, for a command, for a session the page made, or to restart a session on another account. Its program keeps running and the PTY process keeps its screen until a page attaches to it, takes it over, or its grace period ends (ADR-0013, ADR-0242, ADR-0298, ADR-0313, ADR-0350).
_Avoid_: orphan terminal, disconnected terminal, dangling terminal

**Attach**:
To give a terminal a new terminal port, replacing any it had, which it answers with a snapshot and then the live output, or, if its program ended while it was detached, with its final screen and its exit.
_Avoid_: reconnect, reopen, rebind

**Take over**:
To give a page that opens a session the detached terminal its claude already runs in, under the id the page made, instead of starting a second claude (ADR-0242).
_Avoid_: adopt, claim, steal

**Grace period**:
How long a detached terminal waits for a page before its program is reaped. The terminal of a session that plays a flow step has none until that step ends (ADR-0242), one a command started has none at all (ADR-0313), and one the host started for the page has none until a page took it over and went (ADR-0350).
_Avoid_: linger time, keep-alive

**Gone terminal**:
A terminal that was closed, or whose program ended, and that no page can attach to again.
_Avoid_: dead terminal, stale terminal

**Link card**:
The card the page shows over a link of a terminal while the pointer is on it, naming where the link goes before the user opens it.
_Avoid_: link tooltip, link preview, hover card

**Path link**:
A path of a file in the task's worktree that a terminal shows as a link (ADR-0130).
_Avoid_: file link, file reference

**Terminal find**:
The search of the text a terminal holds, which for a full-screen program is only its screen (ADR-0132).
_Avoid_: terminal search
