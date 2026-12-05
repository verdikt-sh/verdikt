---
status: accepted
---

# 0070 — A task folder is watched by `@parcel/watcher` in the host, while a page looks at it

A document an agent writes in its task folder must show in the task view without anyone asking again. Watching a folder needs a native module, and the one Verdikt uses, `@parcel/watcher`, has open FSEvents bugs on macOS that freeze or deafen the whole process.

**Only the task folder is watched, behind a port of the worktree module.** `FILE_WATCHER_PORT` watches one folder and signals `changed` or `lost`; `WorktreeService.watchTaskFolder` only ever hands it `.verdikt/tasks/<slug>` of a ready worktree, never the whole worktree.

**A watch exists only while a viewer looks.** `document.watchList` keeps the task folder watched while at least one viewer looks at the list, the task is on and its worktree is ready; `document.list`, which the sidebar preloads on hover, opens none.

**Every signal rescans the folder.** A change, a lost watch, a new viewer, the task turned on, a ready worktree and `DocumentService.rescan` all read the whole folder again, and the stream sends the list only when it differs ([ADR-0043](0043-the-first-stream-pairs-a-snapshot-with-a-watch-pulled-by-cursor.md)). FSEvents drops and merges events, so no event is applied as it is, and a lost watch is made again with no timer.

**Stopping a watch follows one rule, or the host freezes.** Parcel stops its FSEvents stream twice, without a lock, when the watched folder is deleted while `unsubscribe` runs (parcel #271). `stop()` therefore waits for the deletion of a folder that is gone, and lets it settle, before it unsubscribes, and is bounded in time; a folder is never subscribed again while its previous watch is still stopping. The package stays out of the host's bundle and loads on first use, so the boot budget never sees it.

Accepted risks:

- **#271**, in the window the rule leaves: a deletion of the folder in the millisecond before `unsubscribe` freezes the whole host, deaf to `SIGKILL`, until the Mac restarts; it is not a crash the supervisor can restart.
- **#268**: a FIFO renamed in the folder deafens every watch of the host and leaves the last `unsubscribe` pending; a rescan or a new viewer still reads the folder.

Rejected: a child process of its own for parcel, which contains both bugs but costs a canary to notice #268, about 40 MB per child, a change to `ProcessService`, and 3.6 s more at every host start per frozen child until the Mac restarts; it stays possible later as a second adapter of `FILE_WATCHER_PORT`.

[ADR-0163](0163-the-file-watcher-is-a-module-of-its-own-that-watches-task-and-flow-folders.md) replaces "Only the task folder is watched, behind a port of the worktree module": `FILE_WATCHER_PORT` now belongs to the `file-watcher` module, and the flow catalog watches the flow folders too, while a page reads it.
