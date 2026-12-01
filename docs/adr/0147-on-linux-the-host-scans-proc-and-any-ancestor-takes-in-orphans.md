---
status: accepted
---

# 0147 — On Linux the host scans `/proc`, and any ancestor takes in orphans

ADR-0006 has the host scan the process table through `sysctl`, with `ps` taking over when it cannot load, and looks for escaped processes among those whose parent is launchd, pid 1. On Linux there is no `sysctl` table, so the host fell back to `ps`, which costs a process each second and gives no details: without a process's environment and folder, the marker that proves a process ours could never be read, so no escapee was ever reaped and no suspect logged. And under GNOME, a process that loses its parent goes to `systemd --user`, a subreaper, not to pid 1.

**The host reads `/proc` on Linux.** `ProcfsProcessTableClient` lists `/proc`, reads each `stat` for the parent, the group, the state and the start time, the boot time of `/proc/stat` plus the start ticks over 100 per second, which gives to the second what `ps` gives, and runs the same self-test as `sysctl`. On a machine of about 750 processes a read costs about 7 ms against about 25 ms for `ps`; it reads 128 processes at a time and yields to the event loop between them, so no read holds the host for more than about 2 ms. It inspects a process through its `cmdline`, `environ` and `cwd`, so the marker proves a Linux escapee as it does a Mac one. The process adapter picks `sysctl` or `/proc` by the host platform config reads (ADR-0152), and `ps` still takes over when the one it picked cannot load.

**Any ancestor of the host takes in orphans.** A process orphaned by the host's trees goes to the nearest ancestor of it that is a subreaper, or to pid 1, so the host counts as orphans the processes whose parent is pid 1 or any of its own ancestors, `orphanParents` in `libs/process/process-tree.ts`. On macOS those ancestors are the app and launchd, so nothing changes there but a few more rows inspected; only the marker still kills, and a working directory still only logs a suspect.

This replaces, in ADR-0006's "The host scans once for everyone, through `sysctl`", the fallback to `ps` on Linux, and adds to ADR-0006 the parents an orphan may have, which the code limited to pid 1; ADR-0006 stays accepted for the rest.

Rejected: keeping `ps` on Linux, which leaves escapees unproven; asking each candidate parent whether it is a subreaper, which `/proc` does not say; spawning a probe at start to see who takes in an orphan, a process on the boot path for an answer the ancestry already gives; and reading `/proc` with one asynchronous read per process, which took 27 ms and still held the loop 13 ms on callbacks.
