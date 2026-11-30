# PTY

Capability: runs a live program in a pseudo-terminal.

`PtyService` starts and stops a program in a PTY through the `process` module, which owns and reaps it, and connects the host to the PTY process (ADR-0010). The PTY process runs `pty.runner.ts`, which keeps each PTY's screen and talks to the page on the terminal port it is given (ADR-0009, ADR-0012). For a PTY whose start asks for it, the PTY process also answers the program's status probe and passes the host each status report it reads in the output (ADR-0060). It also follows whether each program asked for bracketed paste, and pastes a text the host hands it as one bracketed frame, or says why it wrote nothing. For a PTY whose start asks for it, the PTY process hands the host the last screen once its screen parsed the program's last output, before it says the program exited, and lets go of the screen only after (ADR-0113).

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
The visible rows of a PTY's screen once it parsed its program's last output, history left out.
_Avoid_: final snapshot, screenshot

**Status report**:
The state a program writes in its output for the terminal that answered its status probe.
_Avoid_: status escape, program status

**Bracketed paste**:
The mode a program turns on and off in its output to be told where a paste starts and ends.
_Avoid_: paste mode, safe paste
