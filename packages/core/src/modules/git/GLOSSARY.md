# Git

Capability: runs git on a repository of this device.

`GitService` is the only way into git: it finds the `git` of the agent environment once, refuses one that is missing or older than 2.38, and runs each command through `ProcessService.run()` in one of two modes. `GitPort` has a CLI adapter and an in-memory fake.

## Language

**Probe**:
The one-time search for the git Verdikt runs, which fails when no usable git of at least 2.38 is found.
_Avoid_: detection, check

**Internal mode**:
The way Verdikt runs git to read a repository, out of reach of the user's environment, hooks, network and prompts.
_Avoid_: safe mode, plumbing mode

**User mode**:
The way Verdikt runs git when the user's own setup must apply, with their environment, hooks, filters and credentials, but never a prompt.
_Avoid_: porcelain mode, normal mode

**Failure**:
Why a git command did not do its job, as one of a closed set of codes.
_Avoid_: error message, error text

**Worktree entry**:
A worktree as git has registered it for a repository, whether or not its folder is still on disk (ADR-0088).
_Avoid_: worktree record, registration

**Snapshot**:
A commit of everything a worktree holds at one moment, tracked files and new ones alike, minus what git ignores, that no branch points at (ADR-0224).
_Avoid_: stash, backup commit

**Run ref**:
A ref of Verdikt's own, outside the branches and tags, that keeps a snapshot a flow run of a task needs (ADR-0224).
_Avoid_: hidden branch, temporary branch

**Three-way merge**:
The merge of two commits against the commit both started from, computed by git without touching the worktree, that yields a tree, or the paths both changed apart with the tree that holds conflict markers where git could write them.
_Avoid_: rebase, cherry-pick
