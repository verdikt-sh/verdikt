---
status: accepted
---

# 0359 — Storage is measured when a page asks, and walks each folder once

[ADR-0351](0351-what-the-device-keeps-is-declared-measured-apart-and-removed-by-proof.md) shows the last measure and replaces it behind. The measure started when the screen read the figures. Each new figure made the screen read again, so an open page measured without end, and one **Custom rule** walked every worktree again each time. A large set of worktrees kept a core or more busy for as long as the page stayed open.

**Reading never measures.** `deviceStorage.measure` is a command of its own. The Storage pages send it when they open and when the window is focused again, and a measure less than a minute old answers it. The change that ends a step makes the page read once, and reading starts nothing; only the upkeep asks for a list to be refreshed behind. Copying the documents of members under a maximum size can also ask for a measure, since it must know the room left.

**A measure goes from the quickest to the slowest.** The files of the app come first, then the tables, then the worktrees and the folders of the agents. The upkeep may run only the first steps, and a page that asks meanwhile gets a whole measure after it. The page shows what is known, and says "Measuring…" while a first measure is not complete.

**A worktree is walked once.** One `du` gives the size of the worktree and of the ignored folders in it, down to four levels; a deeper one takes a second `du`, since listing every level of a large tree costs more. What a rule matches is found by name with one `find`, and takes its size from what was measured; only a match inside a larger ignored folder is sized on its own. A worktree with a pin on a path is still read folder by folder. Changing the days of a rule walks nothing, since the days only filter what was found.

**A removal never trusts those figures.** It reads the real paths again right before it deletes, as [ADR-0352](0352-a-removal-is-proven-again-as-it-happens.md) asks, and the next measure waits for the walk it overtook, then walks again. What a rule matched in that worktree is forgotten.

**Short lists do not wait behind walks.** Walks of worktrees run two at once. The removals and the sizes of named paths have two places of their own beside them, so a page that lists something small answers while the worktrees are measured.

**The upkeep measures only what may act.** Each hour it lists the kinds a rule concerns. With a storage limit, it measures the files of the app, and goes on to the tables and the worktrees when the last total is at 90% of the limit or more and the limit has something to remove or stops what comes in, or when they were not measured for six hours: reading every page of a large database costs seconds of processor too.

**Browse sorts, groups and filters one listing.** It is held for a minute and dropped at once when a choice, a rule, a removal, a move or the reach of a server changes. A file that something other than Verdikt takes away, such as a conversation its agent clears, shows within that minute.

The trade-offs: figures on a page left open grow old, and say since when. A folder that grows very fast far from the limit can pass it for up to six hours before the upkeep sees it. A device stopped at its limit is measured whole each hour, so that it starts again within the hour once something else made room. Up to four commands can run at once, all at the lowest priority.

Set aside: a timer on the open page, which spends the battery for figures nobody asked again; a watcher over the worktrees, for the reason ADR-0351 gives.
