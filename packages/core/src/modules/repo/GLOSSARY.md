# Repo

A repo is a git repository of this device that the user added to Verdikt, so that its tasks can get worktrees. `AddRepoCommand` asks the folder picker for a folder, checks with git that it is inside a repository and keeps its root, and announces a repo it had not yet with `RepoAddedEvent`; `ListReposQuery` lists the repos with the first name their branches start with and the **Starting ref** a new task would start from, read by `RepoService.startingRef` without fetching; `RepoService` hands a repo to the task, skill and flow modules, and gives the flow module the address of a file on GitHub: `gitHubFileUrlOf` for a repo whose `origin` is on `github.com`, on the base ref or else on `HEAD`, and `gitHubFileUrl` for a named GitHub repository, on `HEAD`. `RepoService.base` names the base ref of a repo and its commit, and `RepoService.baseFiles` reads the files of a folder in that commit for the skill and flow modules; `RepoService.fetchBase` fetches `origin` in the background as the host starts, at most once every five minutes per repo, and `RepoBaseMovedEvent` announces a base commit that moved (ADR-0190). `RepoService.freshBase` fetches the base ref's branch right before a task's worktree is made, never skipped by those five minutes, and gives the worktree module the **Base** it records: the ref, its commit, and whether the fetch failed and when the repo was last fetched (ADR-0281). Each repo is one row of a table only the host has (ADR-0025).

## Language

**Repo**:
A git repository of this device the user added, whose tasks each get a worktree of it.
_Avoid_: project, codebase, workspace

**Root**:
The folder of a repo's main checkout, which a repo is known by and its worktrees branch off.
_Avoid_: path, directory, top level

**Repo name**:
The last folder of a repo's root, which names the repo in the menu and the folder of its worktrees.
_Avoid_: label

**Repo remote**:
The repository a repo's `origin` points to, the same for every clone of that repository whatever URL it was cloned from.
_Avoid_: remote URL, origin URL, upstream

**Base ref**:
The remote branch `origin/HEAD` of a repo points to, such as `origin/main`, which a task's new worktree branches from and whose commit the project flows and project skills are read at (ADR-0190).
_Avoid_: default branch, main branch

**Starting ref**:
The ref a new task of a repo starts from: its base ref, or else the branch checked out in its clone.
_Avoid_: start point, starting branch

**Folder picker**:
The system dialog in which the user picks the folder of a repo to add, opened by the main process for the host.
_Avoid_: file dialog, browser
