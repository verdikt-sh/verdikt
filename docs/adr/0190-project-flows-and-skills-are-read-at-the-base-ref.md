---
status: accepted
---

# 0190 — Project flows and skills are read at the base ref

A task starts in a new worktree branched from the repo's base ref, `origin/HEAD`. [ADR-0164](0164-flows-are-yaml-files-read-from-the-project-and-the-users-folder.md) and [ADR-0047](0047-skills-are-read-from-their-files.md) read the project flows and project skills from the main checkout, which may sit on any branch, behind its remote or with uncommitted files. Verdikt then offered a flow or a skill the task's worktree did not have, or hid one it did. This ADR replaces, in both, the sentence that reads project files from `<root>`; the rest of both stays, and so do the organisation and personal flows and skills, which keep reading their folders.

**The base ref is the source of truth for project files.** `RepoService.base` resolves `origin/HEAD` of a repo to a ref, such as `origin/main`, and the commit it points to; `RepoService.baseFiles` lists the files of a folder in that commit, at most a given size each, through `git ls-tree` and one `git cat-file --batch`, with no checkout. A symlink inside the commit is followed when its target is in the commit too. The skill module reads `.claude/skills/*/SKILL.md` that way and the flow module `.verdikt/flows/*.yaml` and `*.yml`. A repo with no `origin/HEAD`, or a git that fails, falls back to the working tree as before.

**A working-tree flow that is not at the base is a local draft.** A project flow whose file in the working tree is missing from the base, or differs from it, is listed from the working tree, resolved against the base's skills and the working tree's, and marked a local draft. It stays launchable: New task shows the draft badge in the `/` menu and warns that the task's worktree may not have it or the skills it calls. A draft offers "Open in <editor>", never "Edit on GitHub", whose address would show the base's file. Running a flow does not change: each step still starts a session in the task's worktree (ADR-0175).

**A launch says where a project flow comes from.** Run from, in New task, and the flow banner of a task name its source: the base ref and its short commit, or "working tree" when the repo has none.

**The base follows the remote without a timer.** The host runs `git fetch origin` in the background for every repo as it starts, and for a task's repo once that task's worktree is made, at most once every five minutes per repo, through `RepoService.fetchBase`; opening New task calls nothing, so it never waits on the host. When the base commit moves, the repo module publishes `RepoBaseMovedEvent`; the flow catalog hears it and also watches the file of the base ref under `.git/refs/remotes/`, so a fetch made outside Verdikt rereads the catalog too.

**Git is reached through the repo module, not a disk adapter.** The reading sits behind `GitPort` and `RepoService`, not as a second `FlowDiskPort` or `SkillDiskPort` adapter: it needs the repo's base, which only the repo module knows, and the flow catalog still reads the working tree to find drafts.

Set aside: reading the files of the task's own worktree, which does not exist before the launch; a checkout or a worktree of the base, which costs a copy of the repo for a list; a fetch on a timer, which costs the network when nobody looks; a fetch New task asks for as it opens, which puts a host call on a path that must have none.
