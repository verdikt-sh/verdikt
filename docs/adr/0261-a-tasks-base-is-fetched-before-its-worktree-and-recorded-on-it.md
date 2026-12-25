---
status: accepted
---

# 0261 — A task's base is fetched before its worktree and recorded on it

A new task branched from `origin/HEAD` as the last fetch left it, which could be hours old, or from the clone's `HEAD` without saying so, and nothing kept which commit it started from. [ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) fetched a task's repo only once its worktree was made, at most once every five minutes. This ADR replaces, in ADR-0190, the fetch "for a task's repo once that task's worktree is made"; the rest of ADR-0190 stays, the fetch of every repo as the host starts included.

**The base is fetched right before the worktree is made.** When a repo has a base ref, `RepoService.freshBase` runs `git fetch --quiet --no-tags <remote> <branch>`, that one branch only, inside the asynchronous creation of the worktree ([ADR-0121](0121-a-task-reads-on-while-its-worktree-is-created-and-turns-off-when-left-on.md)), bounded by the same timeout as every fetch. It counts for the five-minute throttle of `RepoService.fetchBase` but is never skipped by it, and a base commit that moved still publishes `RepoBaseMovedEvent`. The fetch runs before the worktree's turn in its repo's line, so a slow network never holds up the other worktrees of the repo. The worktree module receives the base through a function of `CreateWorktreeInput`, since it does not depend on the repo module. `git worktree add` is still given the ref name, so the branch keeps its upstream.

**A failed fetch never fails the task.** Offline, refused or timed out, the worktree starts from the local copy of the ref, and the task page says the fetch failed and how old that copy is, from the time git last wrote `FETCH_HEAD`, read before the fetch, since a failed fetch empties it.

**The base is recorded on the worktree.** The worktree row keeps the ref, the commit its branch started at, read once the branch is made, the remote, whether the fetch failed and when the repo was last fetched. The task page shows `from <ref> · <short commit>`. A task made before this record has no base and shows none.

**A repo without a base ref says so before launch.** It starts from the branch checked out in the clone, as before, without fetching, and the note under the prompt names that branch. `ListReposQuery` gives each repo the ref a new task would start from, read without fetching, so opening New task still calls no git command it waits on.

**A recreated worktree starts again from its recorded base.** When its branch is gone, the recreation starts a new branch from the recorded ref, and from the repo's base ref only when that ref no longer exists, then records the commit its new branch started at. It does not fetch.

Set aside: fetching every remote, which costs the network for refs no task uses; giving `git worktree add` the commit, which loses the upstream of the branch; failing the task when the fetch fails, which blocks work offline; a full `git fetch origin` before each task, which waits on every branch of a busy remote.
