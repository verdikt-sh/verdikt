# PTY

Capability: runs a live program in a pseudo-terminal.

`PtyService` starts and stops a program in a PTY through the `process` module, which owns and reaps it, and connects the host to the PTY process (ADR-0010). The PTY process runs `pty.runner.ts`, which keeps each PTY's screen and talks to the page on the terminal port it is given (ADR-0009, ADR-0012); a PTY may start with no port, its screen kept until one is attached (ADR-0242). For a PTY whose start asks for it, the PTY process also answers the program's status probe and passes the host each status report it reads in the output (ADR-0060). For a PTY whose start asks for it, the PTY process hands the host the last screen once its screen parsed the program's last output, before it says the program exited, and lets go of the screen only after (ADR-0113), and hands it over while the program runs too, once its output is quiet, sooner when the host asks for it (ADR-0313), and before Verdikt stops the program, from when that PTY is a **Frozen PTY** (ADR-0257). It also writes the **Typing** the host asks for (ADR-0313). An input or a resize that a program's PTY refuses is logged and ends nothing else; any other error ends the PTY process, since it may have lost part of a program's output, and that terminal would look alive without it.

The PTY process is told before Verdikt stops any program, by the same request that freezes a PTY that hands over its last screen. Any other PTY is not frozen: its input and its screen go on, and the page is told that its program ended by a signal, SIGHUP when it exited with a code, since `ProcessService` hangs it up first. The host still reads the real exit (ADR-0337).

## Language

**PTY**:
A pseudo-terminal running one program, whose output is a stream of characters and whose input is what the user types.
_Avoid_: tty, pty session

**PTY process**:
The utility process that runs every PTY outside the host and answers the host's spawn requests.
_Avoid_: pty host, pty worker, pty server

**Screen**:
What a PTY shows right now, history and the mouse and cursor modes its program set included, kept in the PTY process so a page can be sent it again as a terminal's snapshot.
_Avoid_: buffer, terminal state, framebuffer

**Last screen**:
The visible rows of a PTY's screen once it parsed its program's latest output, history left out, or those of the alternate screen the program left as it exited.
_Avoid_: final snapshot, screenshot

**Frozen PTY**:
A PTY that hands over its last screen, whose program Verdikt is about to stop, whose screen no longer changes and whose input is no longer sent.
_Avoid_: paused pty, stopped pty

**Typing**:
What the host asks a PTY to be sent in place of the user: a message, written as one bracketed paste then Enter and only while the program takes such pastes, or keys of a closed list (ADR-0313). It is refused while a paste of the page is still on its way to the program, for two seconds at most, so it never lands inside that paste.
_Avoid_: input injection, keystrokes, paste request

**Status report**:
The state a program writes in its output for the terminal that answered its status probe.
_Avoid_: status escape, program status
