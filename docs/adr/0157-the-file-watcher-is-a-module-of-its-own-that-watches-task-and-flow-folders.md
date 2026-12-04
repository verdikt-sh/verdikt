---
status: accepted
---

# 0157 — The file watcher is a module of its own, which watches task folders and flow folders

[ADR-0070](0070-a-task-folder-is-watched-by-parcel-in-the-host-while-a-page-looks-at-it.md) put `FILE_WATCHER_PORT` in the worktree module, for the task folder alone. The Flows tab must also show a flow written by hand, by Verdikt or by a fetch of the organisation plugin ([ADR-0156](0156-organisation-skills-and-flows-come-from-a-plugin-repository.md)) without anyone asking again, and a module may not use another module's port token ([ADR-0016](0016-a-core-module-owns-one-capability-behind-a-public-surface.md)).

This partly replaces ADR-0070, at "Only the task folder is watched, behind a port of the worktree module": the port moves to a module of its own and flow folders are watched too. The rest of ADR-0070 stands, `@parcel/watcher`, its rule for stopping a watch and its accepted risks included.

**The watcher is the `file-watcher` module.** It holds `FILE_WATCHER_PORT`, its Parcel and fake adapters, and `FileWatcherService.watch`, which watches one folder, not its subfolders, for the files a filter keeps, and signals `changed` or `lost`. The worktree module and the flow module both reach it through that service; neither knows `@parcel/watcher`.

**Only task folders and flow folders are watched.** The worktree module still hands it only `.verdikt/tasks/<slug>` of a ready worktree, never the whole worktree. The flow catalog watches each flow folder, `.verdikt/flows/` of every registered repo, `~/.verdikt/flows/` and `flows/` of the organisation plugin's clone, kept to `.yaml` files.

**A flow folder is watched only while a page reads the catalog**, as a task folder is only while a viewer looks at its documents. The last reader gone, the catalog stops every watch; a lost watch is made again as soon as the readers are woken, and every signal has them read the catalog again rather than applying a change as it is. A flow folder that does not exist yet, such as `.verdikt/flows/` of a repo with no flow, cannot be watched: while a page reads the catalog, the flow module's `FlowFolderWatchService` checks again every 2 s that this folder exists, one file-system check per missing folder, rather than by watching its parent, which Parcel would watch with all its subfolders, the whole repo for `.verdikt/`. The check reads neither the repos, nor the skills, nor the catalog: only once the folder appears is it watched, and the catalog read again. No timer runs while every folder exists or nobody reads the catalog. Adding a repo has the catalog read and watch its folders again.

Set aside: a second port of the same capability inside the flow module, which would copy the adapter and ADR-0070's rule for stopping a watch into a second place; reading every flow folder again on a timer, which the idle budget forbids; letting the flow module import the worktree module's port token, which ADR-0016 forbids.
