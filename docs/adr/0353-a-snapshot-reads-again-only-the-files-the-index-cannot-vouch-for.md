---
status: accepted
---

# 0353 — A snapshot reads again only the files the index cannot vouch for

The snapshots around variants and lanes ([ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md), [ADR-0226](0226-lanes-own-worktree.md)) were built from an empty index. Git then knew the date of no file, so each snapshot read and hashed the whole worktree: one before the lanes, one per lane, one before the merge. In a large repository that was most of the wait before the next step. An empty index had one merit: nothing the index hides could be left out.

**A snapshot holds the same files as one built from an empty index, and only gets there sooner.** It starts from a copy of the worktree's index, and git reads again only the files whose size or dates moved. This replaces how ADR-0224 builds its snapshots, not what they hold.

**The copy forgets every file whose dates do not settle what git would store**, so git reads those as before:

- a file whose last change, to the nanosecond, is not the one the index holds;
- a file marked assume-unchanged or skip-worktree, or still in conflict;
- a file git rewrites on its way in: a filter, `text`, `eol`, `ident` or an encoding. `text=auto` is not one of them, since git leaves such a file as its index has it.

**Verdikt compares the last change to the nanosecond, because git compares dates to the second.** Git trusts a file older than its index. A file written twice in one second, with one size and looked at in between, is missed when the index lands in a later second: after a long `git add`, or on a clock that went back. Random histories replayed against an empty index found it. The change date (`ctime`) moves with every write and cannot be set by hand, so an edit whose date was put back is seen too. A disk that keeps whole seconds has every file read again.

**On any doubt, every file is read**: no index, one that cannot be read or copied, a git command that fails on the copy, or a `.gitattributes` the worktree changed, since the dates were taken under other rules.

Consequences: one case differs, and there the snapshot holds what `git commit` would. A file whose line ends or filter git would now treat otherwise, because of the user's git config or of a `.gitattributes` already committed, is taken for unchanged while its dates stand. Verdikt reads the dates from `git ls-files --debug`, a form git does not promise to keep: when it no longer fits, every file is read. Checkpoints and archives keep their own rules ([ADR-0340](0340-an-archive-keeps-the-edits-git-was-told-not-to-look-at.md)).

Set aside: the copy of the index as it is, which loses the edits git was told not to look at; and a copy dated earlier, so that git itself doubts the last seconds, which covers only a delay chosen in advance and has every file of a fresh checkout read again.
