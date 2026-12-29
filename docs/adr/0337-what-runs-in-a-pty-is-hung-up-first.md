---
status: accepted
---

# 0337 — What runs in a PTY is hung up first

[ADR-0051](0051-a-session-stops-by-its-tree-hangup-then-term-then-kill.md) gave the hang-up to sessions alone and rejected it for every other owner, thinking of scripts and git commands. A task's shell was not weighed. An interactive zsh or bash ignores SIGTERM and obeys SIGHUP, the signal a terminal sends when it closes. So closing an idle shell waited the whole grace and ended by SIGKILL: 5.1 s, which turning a task off waits for before its teardown script, and 2.2 s of the 3 s the host has to quit. A shell killed that way does not save its history either.

**Whatever `PtyService` starts is hung up first, whoever owns it.** The process keeps on its record that it runs in a PTY, and `ProcessService` picks the steps of ADR-0051 for it: SIGHUP, up to 1,500 ms, SIGTERM, the grace period, SIGKILL. The same reaper finds and signals the tree. This replaces the sentences "Only a process owned by a `session` gets the hang-up" and "Every other owner keeps the steps it had" of ADR-0051 for what runs in a PTY. Scripts, git commands and every other process outside a PTY keep SIGTERM first.

**When the app stops, a PTY that is not a session's gets SIGHUP and SIGTERM together.** The hang-up has no wait of its own, so the shutdown budget does not grow. A PTY already closing by then, as when closing the window is what quits, keeps the steps it started with: it may get SIGTERM only 1,500 ms after SIGHUP, within the same budget, and the watchdog takes what is left. A session, the start-up cleanup and the watchdog keep the steps ADR-0051 left them.

**A shell Verdikt stopped is told to the page as ended by a signal.** Hung up, a shell exits by itself with a code, as when the user leaves it with `exit`, and the page opens a new shell on the next visit only when the last one was not left by the user. So the PTY process, told of the stop before any signal, puts the hang-up in the exit frame. The exit the host reads stays the real one, and a session keeps its own.

An idle shell now closes in about 0.1 s, and as fast when the app stops. We accept that a program left running in a shell is hung up, as when any terminal window closes, and that a program that ignores both SIGHUP and SIGTERM takes 6.6 s to close with its shell instead of 5.1 s, while the time to quit stays the same.

Rejected: naming the `worktree` owner beside `session`, since scripts and git commands share it; sending SIGHUP and SIGTERM together on a normal close too, which would give a program that saves its work on a hang-up no time to finish it.
