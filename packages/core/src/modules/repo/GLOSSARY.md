# Repo

A repo is a git repository of this device that the user added to Verdikt, so that its tasks can get worktrees. `AddRepoCommand` asks the folder picker for a folder, checks with git that it is inside a repository and keeps its root, and announces a repo it had not yet with `RepoAddedEvent`; `DisconnectRepoCommand` makes a repo a **Disconnected repo** and announces it with `RepoDisconnectedEvent`, and adding its folder again connects it back under the same id (ADR-0259); `ListReposQuery` lists the repos still connected with the first name their branches start with; `RepoService` hands a repo to the task, skill and flow modules. `RepoService.base` names the base ref of a repo and its commit, `RepoService.isBaseMissing` tells a repo whose `origin` has branches but no base ref among them, and `RepoService.baseFiles` reads the files of a folder in that commit for the skill and flow modules; `RepoService.fetchBase` fetches `origin` in the background as the host starts and once a task's worktree is made, at most once every five minutes per repo, and `RepoBaseMovedEvent` announces a base commit that moved (ADR-0190). `ListBranchesQuery` lists the branches a repo has on its remote and on this device, from the refs git already holds, and `ChooseStartBranchCommand` keeps one of them as its **Start branch**, announced by `RepoStartBranchChosenEvent`; `RepoService.startAt` gives the commit of a start branch and refuses one that is gone with `BranchGoneException`, `RepoService.startRefOf` gives the start ref a task recorded, or none once its branch is gone, and `RepoService.isUncommittedOffered` tells whether the flows of the working tree go with a start branch (ADR-0265). `ListAgentFilesQuery` lists the agent files of a repo, `AGENTS.md`, `CLAUDE.md` and `.claude/CLAUDE.md` at its root, with their line counts, read in its base commit, or in the commit its checkout is on when it has no base ref, and fails when git cannot read them; Verdikt never reads their text into a session. `OpenAgentFileCommand` opens one of them in the default editor, as the repo's checkout holds it, which may differ from the base commit. Each repo is one row of a table only the host has (ADR-0025).

## Language

**Repo**:
A git repository of this device the user added, whose tasks each get a worktree of it.
_Avoid_: project, codebase, workspace

**Disconnected repo**:
A repo the user took out of the lists of repos and flows at a date, whose tasks and sessions go on, and which adding its folder again brings back as it was (ADR-0259).
_Avoid_: deleted repo, removed repo, archived repo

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
The remote branch a repo's work starts from unless the user chose another **Start branch**: the one `origin/HEAD` points to, or else `origin/main`, then `origin/master` (ADR-0190, ADR-0253).
_Avoid_: default branch, main branch

**Start branch**:
The branch of a repo, on its remote or on this device, that its new tasks start from: its commit gives their flows, scripts, skills and worktree. It is the base ref until the user chooses another, and each task records its own (ADR-0265).
_Avoid_: source branch, base branch, chosen branch

**Agent file**:
A file at a repo's root that the agent reads by itself as each of its sessions starts, kept apart from the text Verdikt adds to a session.
_Avoid_: instructions file, memory file, project prompt

**Folder picker**:
The system dialog in which the user picks the folder of a repo to add, opened by the main process for the host.
_Avoid_: file dialog, browser
