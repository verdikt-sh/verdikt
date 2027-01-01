---
status: accepted
---

# 0290 — A new worktree waits ninety seconds at most for the remote it starts from

[ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) fetches a repo in the background, as the host starts and once a task's worktree is made, so a task started from the refs the last fetch left, up to hours old. This ADR adds one wait to its section "The base follows the remote without a timer". The rest of that section stays, and opening New task still calls nothing.

**A new task fetches right before its worktree is made**, and again when that worktree is made again after a failure. `RepoService.freshStart` fetches the remote of the start branch of [ADR-0268](0268-a-task-starts-from-the-branch-the-user-chose-for-its-repo.md), `origin` when none was chosen. The five minutes never skip it, a fetch of `origin` counts for them, and a fetch of the same remote already under way is joined, since two would fight over the same refs.

**Only the agent waits.** The page of the task is open meanwhile. The wait comes before the queue of the repo's worktrees, so a slow network holds up no other task.

**The network never fails a task.** After ninety seconds, or when the fetch fails, the worktree starts from the refs git has. Ninety leaves a large repo behind a slow network the time to answer, and a machine that is offline rarely waits that long, since git fails as soon as it finds no host. Git stops any fetch after two minutes, no longer after one, so that a late fetch goes on behind and serves the next task.

**Nothing waits when there is nothing to fetch**: a local start branch, a repo with no base ref when no branch was chosen, a task in the checkout. A task picked up from another member does not wait either: it keeps starting from the last fetch.

Consequences: a flow is read before the wait, so its worktree may be slightly newer than the flow it runs, and Run again compares that as any other change ([ADR-0279](0279-the-modified-flow-of-a-run-is-read-in-the-worktree-of-its-task.md)). A run of an automation waits before its flow is read instead, once more when that fetch failed, and its worktree starts from there without another fetch. A crash during the wait leaves no worktree written down, the case where ADR-0268 has a retry take the current choice of the repo.

Set aside: failing the task when the fetch fails, which would stop all work offline; stopping the fetch at the ninety seconds, which would throw away what a slow network has nearly brought; recording the commit a task started from, which nothing needs.
