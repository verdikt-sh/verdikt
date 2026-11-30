# Repo

A repo is a git repository of this Mac that the user added to Verdikt, so that its tasks can get worktrees. `AddRepoCommand` asks the folder picker for a folder, checks with git that it is inside a repository and keeps its root; `ListReposQuery` lists the repos with the first name their branches start with; `RepoService` hands a repo to the task and skill modules. Each repo is one row of a table only the host has (ADR-0025).

## Language

**Repo**:
A git repository of this Mac the user added, whose tasks each get a worktree of it.
_Avoid_: project, codebase, workspace

**Root**:
The folder of a repo's main checkout, which a repo is known by and its worktrees branch off.
_Avoid_: path, directory, top level

**Repo name**:
The last folder of a repo's root, which names the repo in the menu and the folder of its worktrees.
_Avoid_: label

**Repo remote**:
The repository a repo's `origin` points to, written `host/owner/repo` with the host in lowercase and no scheme, user, port or `.git`, so that two clones of one repository on two Macs share it whatever URL each cloned from. A task keeps the remote of its repo when it is created, and shares it with its organisation.
_Avoid_: remote URL, origin URL, upstream

**Folder picker**:
The dialog of macOS in which the user picks the folder of a repo to add, opened by the main process for the host.
_Avoid_: file dialog, browser
