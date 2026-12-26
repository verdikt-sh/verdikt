---
status: accepted
---

# 0284 — Archiving a task interrupts its unfinished runs, and a restore brings them back

Archiving a task canceled its unfinished flow runs for good. A person who archived a task whose run waited for an answer, then clicked Undo, found the task back and its run over: the question, the variants to compare and the work of the lanes were out of reach. Archiving is a tidying gesture that must cost nothing ([ADR-0255](0255-an-archive-keeps-the-uncommitted-files-and-a-restore-puts-them-back.md)). This changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0241](0241-stopping-a-flow-run-turns-off-what-it-ran-and-archiving-its-task-stops-it.md), "Archiving a task stops its unfinished runs first": replaced by this decision. Stop itself does not change.
- [ADR-0244](0244-a-restart-finishes-what-a-flow-run-left-and-a-lane-loses-nothing.md), where the refs of a lane go when the task is archived, and [ADR-0255](0255-an-archive-keeps-the-uncommitted-files-and-a-restore-puts-them-back.md), where what a lane held uncommitted goes at the archive: both hold for a run that is over, no longer for an unfinished one.
- [ADR-0091](0091-a-restore-answers-first-then-replays-four-steps-it-writes-down.md), "Four steps follow": `worktree` also brings the lanes back, `documents` ends with the runs, and `resume` leaves off the session of a flow step whose conversation cannot be resumed.

**An archive still stops everything that runs.** No session, script, `launch`, workflow or `codex exec` of the task outlives it. The task is archived first and its sessions turn off, as for a task without a flow; then its cleanup, before it runs anything or touches the worktree, interrupts what each unfinished run was still playing. Only the end changes: a step cut off reads **Interrupted**, as when its task turns off ([ADR-0247](0247-a-flow-run-keeps-every-attempt-of-a-step-and-goes-on-without-a-failed-variant.md)), and is not canceled. A run that waited, on a question, an approval, a choice, a failed step or a pause, keeps waiting on the same thing. A run already over does not change.

**The cleanup waits until nothing of a run is under way.** The worktree goes only once each run has settled: a variant step being prepared, a merge being written and a run switching the code ([ADR-0282](0282-a-run-that-goes-back-works-on-its-own-branch-from-a-checkpoint.md)) end first, then what they started is interrupted. Past two minutes the archive fails, keeps the worktree and tries again at the next start, instead of removing a folder something still writes to.

**The worktree of an unfinished run is put away, not lost.** The uncommitted copy of the task also holds the artifacts of the runs, under `.verdikt/runs`, and the `state:` paths of their flows, which git may ignore. Each lane worktree of an unfinished run is kept as [ADR-0244](0244-a-restart-finishes-what-a-flow-run-left-and-a-lane-loses-nothing.md) keeps one that goes, then removed with its row left behind, marked as put away. The lanes of a run that is over go for good, as before.

**A restore brings the runs back and starts nothing.** Once the worktree and the uncommitted files are back, each lane put away comes back at the same path, on the same commit, with its files; once the documents are back, the runs do. A question is asked again with what it showed. An interrupted step offers Continue, Retry and Skip, and nothing of it starts until the user picks one: its conversation opens again, idle, and a session with no conversation to resume stays off, since turning it on would play the step again. A session never created is forgotten, so that Retry creates it. Work no person answers for goes on: a choice already made whose merge was cut is asked of the variant module again. When a lane or a run cannot come back, the step of the restore fails as `flow-not-back`, with Try again, and what was put away stays.

**Nothing of the run can be answered before its worktree is back.** Undo answers before any `git`, so the page of the task shows a run whose folder is not there yet. Until the `documents` step is done, turning on a session, answering or retrying is refused as `FLOW.WORKTREE_NOT_BACK`, and the page shows the progress of the restore in place of the question.

**While the task is archived, its run is silent.** An archived task is off: its run starts no step, notifies nobody and counts nowhere as waiting for the user. The start of the app leaves its run as it is, and so it does while the worktree of a restored task is not back.

Consequences: a task archived before this decision has a canceled run, and it stays canceled. A Codex step runs once and cannot be continued, so it offers Retry and Skip alone. The files git ignores besides those named above, such as `node_modules` in a lane, do not come back, and `launch.sh` runs again in the task's worktree, not in the lanes. The refs of the lanes of an archived task take disk in the repository for as long as it is archived.

Rejected: refusing to archive while a flow runs, as before; pausing the run instead, which would let the step under way end, and the archive wait for it; keeping the worktrees of an unfinished run on the disk, which is what an archive frees; and starting the cut step again on Undo, which would spend tokens nobody asked for.
