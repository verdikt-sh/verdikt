---
status: accepted
---

# 0226 — The items of a `workspace: own` step play at once, each in a lane worktree of its own, and a join brings the kept one back

A foreach step plays one item run after the other in the task's worktree ([ADR-0211](0211-a-foreach-step-plays-one-item-run-after-the-other-under-its-step-run.md)), and the variants of a choose share one start snapshot that each variant is set back to ([ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md)). Items that each take minutes, or that each need a running app, wait for one another, and two of them can never be compared side by side.

**`workspace: own` plays every item of a foreach step at once, each in a lane worktree of its own.** `workspace: shared`, the default, keeps the behaviour of ADR-0211, and a step saved before the key existed reads as `shared`. An item run that plays in a lane worktree is called a lane.

**A lane worktree is a detached worktree beside the task's, made from the start snapshot.** It holds exactly what the task's worktree held when the step started, uncommitted changes included, and the task's branch, `HEAD` and index never move. The task folder and the step's `state:` paths are cloned into it copy-on-write, falling back to a plain copy. Only the host keeps the lane worktrees ([ADR-0025](0025-a-preference-is-one-row-of-a-table-only-the-host-has.md)), with no link to the synced task, so the archive removes the lanes itself.

**A lane works in its lane worktree, on a port range of its own.** Its script steps run there, and its `VERDIKT_PORT` is the base of a range claimed for that lane worktree and given back once it is removed. The repository's `launch` runs once there before the lane's first script step, and its `teardown` before the lane worktree is removed; both run only when already trusted, and never wait for an approval. A lane does not start before its lane worktree is ready; a lane worktree that could not be made fails its lane with the reason, and Retry plays every failed lane again.

**A skill lane's session starts in its lane worktree, always with a new conversation.** Claude Code files a conversation under the folder it ran in, so it cannot be resumed in another worktree: an `own` step only accepts `session: new`. Each lane opens a step session of its own that keeps its lane, and writes its artifacts in its lane worktree, copied to its variant folder in the task's worktree once the lanes are set aside. A lane's `Next step` ends that lane only; the step after the join goes on from the last session that worked in the task's worktree.

**Every `own` step is joined by exactly one later step: a `choose:` step with `merge: winner`, the default, or a `merge: all` step.** Once every lane has ended, each one's work is set aside as a commit on the start snapshot, written from its own lane worktree, under the ref of ADR-0224. A choose keeps the winner by the three-way merge of ADR-0224. A `merge: all` step keeps every lane: git checks each one against the task and the lanes merged before it, and merges them in file order, with no agent, into the task's worktree as uncommitted changes; a lane that failed or was skipped is left out. A flow whose `own` step no step joins, two steps join, or that sets `max_parallel:` or a skill `session:` of `reuse` or `fork`, is listed with its problem.

**A lane in conflict goes to a resolve session, and the step waits for a person only if the agent fails.** The merge step writes the lane's tree, conflict markers included, into the task's worktree, and opens a session with a new conversation, the model and effort of its `resolve:` (`sonnet` and `medium` by default) and a prompt Verdikt writes. At each end of its reply the files are checked for markers again, and once none is left the next lanes merge. When markers stay, or the session stops on an error, the step is held: Resolve in a session lets a person finish in that session, and Leave out puts the task's files back as they were before that lane and merges the next ones without it. `resolve: always` opens one more session after the merge, clean or not, that reviews the diff from the start commit.

**A flow keeps at most 6 lane worktrees at once, and forks at most two levels deep.** The lanes of nested forks multiply. A shared fork inside a shared fork is refused: one of them must be `own`.

**The flow run holds several live step runs while lanes play.** Its current step stays the step that forked; a step-level command (a script end, a budget reached, a Skip, a Retry) reaches one lane, and the step goes on only once every lane has ended.

**Lane worktrees are removed, forced, at the join that ends their step, when the run is over, and when the task is archived.** A join removes the lanes of the step it joins, and only those: `choose` once the winner is kept, `merge: all` once every lane is merged or left out with no conflict waiting. What a lane left uncommitted is lost, since its work is already in its ref. A lane worktree the host stopped while making is removed at the next start, so its step can make it again.

Consequences: lanes cost a worktree, a `launch` and a port range each, which the cap of 6 bounds; a lane's conversation can never be reused by a later step; and a merge of independent parts needs no person unless the resolving agent fails.

This amends ADR-0211 (items may play at once), ADR-0224 (a variant may play outside the task's worktree) and [ADR-0045](0045-a-task-claims-the-lowest-free-port-range-without-probing.md) (a lane worktree claims a port range of its own).
