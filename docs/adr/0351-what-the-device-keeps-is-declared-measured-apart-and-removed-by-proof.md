---
status: accepted
---

# 0351 — What the device keeps is declared, measured apart, and removed only when it is safe

[ADR-0350](0350-each-module-registers-what-it-keeps-and-choices-go-by-scope.md) lets a module register what it keeps, and says itself what is missing: a module that forgets keeps data no screen shows. The sizes are also hard to read. A few worktrees hold hundreds of thousands of files, and the host that would count them also answers every click.

**Everything kept is declared, and a test compares the declarations with what is there.** Each file of the data folder has its name in `DATA_PATHS`, which a lint rule makes the only way to build such a path, and each name says which **Device kind** counts it. Each table of the database is a **Kept table** of a kind, or has its reason in `APP_TABLES`. A spec of the host reads the catalogue of a migrated database and fails on a table nobody named, or on a name whose table is gone. The server has a spec of its own over the list of its Postgres tables.

**Files are measured by `du` and removed by `rm`, in processes of their own.** They run at the lowest priority, two walks at once, and with a time limit; [ADR-0359](0359-storage-is-measured-when-a-page-asks-and-walks-each-folder-once.md) says when, and what runs beside them. A walk of the tree in Node costs the host a callback for each file. A measure that did not reach its end is a failure, never a smaller size.

**A size is what a folder takes counted alone.** A file shared by hard links or by clones, as pnpm and APFS make, counts in full in each folder that has it. Removing one of these folders can thus give back less than its size. Knowing what a removal gives back needs every file of every worktree compared with the others, for a figure that changes at each install.

**The last measure is kept in the database and shown at once.** One row a kind holds its sizes, and one more its list when the kind walks disks or git. The screen reads them after a restart and the new measure replaces them behind. Nothing is measured at the start of the app, only when the screen asks.

**Git says what is ignored in a worktree.** Its answer splits a worktree in two kinds, the ignored files and the rest, whatever the language of the project. An ignored folder is listed by its top path. A folder that only holds ignored things is not one, so what is inside is listed.

**The code of runs and the uncommitted files are sized by git, one pass a repo.** The size is that of the objects no branch, tag or remote reaches. An object two refs share counts in one of them. The code of runs is the checkpoints of a task. Its uncommitted files are what its archive kept, and the version a restore set aside. The lanes and variants under `refs/verdikt/runs/` are in neither: a restore of unfinished work reads them, and they go with their task. A removal deletes the refs of the task asked for, and the disk is free once git cleans its repo, which Verdikt does not start in a repo of the user.

**A removal by hand proves first that nothing is lost by surprise.** It leaves an item of a task that is on, of a session that runs, that waits to be sent, or that an archive or a restore that is not done needs, and removes the others. It asks again right before each item, since one can be turned on meanwhile. The ignored files of a worktree go through the same removal as those of a **Custom rule** ([ADR-0352](0352-a-removal-is-proven-again-as-it-happens.md)), so there is one rule of safety. The folders of lanes are counted whole with the worktrees, since that removal does not reach them.

**The store of conversations no longer drops the only copy.** The agent's own file does not count as another copy, for the agent clears its old ones without a word. No size of the store makes a copy go: it leaves by the choice of the user alone, as [ADR-0357](0357-a-conversation-leaves-this-device-once-its-server-is-proven-to-hold-it.md) says. The store may grow, and the storage screen and the storage limit count it. This changes [ADR-0057](0057-the-host-keeps-a-copy-of-each-conversation.md).

**The events of sessions leave by month, or by their number.** They are listed by task and by month, so the old events of a task that still works can go. While no scope chose a number of days, the latest 100,000 are kept, as before. Once one did, age alone decides, and only a ceiling of 1,000,000 events is left. A month leaves when its last event is old enough, so an event can stay a month longer than asked. The load is listed by day, so that a shorter rule says exactly what it takes.

**The caches of the pages are cleared by the process that shows them.** The host asks it, and it uses what Electron offers for the files, the compiled code and the shaders. Deleting these folders under a browser that runs would break it. Electron clears neither `GraphiteDawnCache` nor `GPUPersistentCache`, and each cleared folder keeps an empty base. That part is one item of its own, which says it is in use, and no removal counts it.

**A conversation says it is only on this device until it is proved otherwise.** The same goes for the documents of an archived task. A sent copy is not a proof: what the server holds has to be compared first.

The trade-offs: the store of conversations has no hard limit any more. A copy dropped while its conversation was there is lost if the agent clears that conversation later. A part of the caches of the pages stays until the app quits. The commits kept under `refs/verdikt/detached/` are counted nowhere, nor are those under `refs/verdikt/runs/`: they can be the only trace of a work with no branch.

Set aside: walking the disk in Node, even in small steps, which holds the disk threads the rest of the host needs; a worker thread, which shares these same disk threads; a cache of the size of each folder, which has to be refreshed by a watcher over the very folders that are too large to watch; `git gc` after a removal, which can take minutes in a repo the user is working in.
