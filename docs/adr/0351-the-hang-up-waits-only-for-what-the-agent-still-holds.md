---
status: proposed
---

# 0351 — The hang-up waits only for what the agent still holds

[ADR-0051](0051-a-session-stops-by-its-tree-hangup-then-term-then-kill.md) gives the whole tree of a session up to 1,500 ms after SIGHUP before SIGTERM, so that the agent can save its state. The tree also holds what the agent left behind, such as a server started with `nohup … &`: its shell ended, the system took it in, and it ignores SIGHUP on purpose (a Node program does not, since Node gives SIGHUP its default effect back when it starts). The agent may be gone in a few milliseconds, and the next flow step, or Resume, still waits the 1,500 ms for a process that was never going to answer.

**The wait after SIGHUP ends once only orphans are left.** An orphan is a process of the tree that no living parent links to the root when SIGHUP is sent. It gets SIGTERM as soon as everything else is gone, with the same grace period after it, then SIGKILL. This changes the sentence "The reaper sends SIGHUP to the tree, waits up to 1,500 ms, then sends SIGTERM" of ADR-0051, for sessions and for what else runs in a PTY ([ADR-0337](0337-what-runs-in-a-pty-is-hung-up-first.md)). The rest of both stays.

**The root alone does not end the wait.** The program Verdikt starts may be a wrapper, a script or a version manager, that dies at once on SIGHUP while the real agent under it still saves. So whatever the root still held through living parents keeps its 1,500 ms, in the root's group or not, and so does what is born after SIGHUP. When the root ended before the hang-up, nothing tells an orphan from an agent whose wrapper left, and the whole wait stays.

An orphan that would need more than SIGHUP to finish has the grace period after SIGTERM for it, 5 s. One that saves on SIGHUP and has no handler for SIGTERM is cut sooner than before; when the app stops, it already gets SIGTERM alone.

Rejected: ending the wait when the root is gone, which takes its time to save from an agent behind a wrapper; not waiting for the former session at all before the next one starts, since the wait protects the conversation, the ports and the checkpoint of a step; sending SIGHUP and SIGTERM together to orphans, which gives one that obeys SIGHUP no moment to do so.
