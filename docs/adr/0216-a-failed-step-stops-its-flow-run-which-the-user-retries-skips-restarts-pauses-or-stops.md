---
status: accepted
---

# 0216 — A failed step stops its flow run, which the user retries, skips, restarts, pauses or stops

A flow run whose script step failed ended `failed` ([ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md)), and a step left running when Verdikt quit ended the run too: one flaky test or one restart of the app threw away every step before it, and the only way on was a new task. Nor could the user hold a run, end it, or play part of it again.

**A failed step stops its run; the run does not fail.** The step run ends `failed`, with its log, and the run waits on a failed route stop, with nothing started by itself: no automatic retry, no carrying on past a failure. **Retry** reruns the same step run at the same round, so a script gets the same `VERDIKT_STEP_RUN_ID` and can tell it already ran. **Skip** ends the step run as skipped, with empty outputs, and goes on to the step below it in the file; a step that reads an output of a skipped step does not start, and the run waits on a needs stop that only Skip or a restart ends. A skipped step run is stored `canceled` while its run is not, so the run model gains no status. A merge step with a conflict left to resolve is the one step Skip refuses ([ADR-0226](0226-lanes-own-worktree.md)). This changes, in ADR-0204, "any other ending fails the step run and the flow run": it fails the step run and stops the flow run.

**At start-up, a step found running with no process is Interrupted.** Its run waits with Retry and Skip; a script step is never started again by itself, and the banner says it may already have acted.

**A restart replays from a step the run played, from the frozen snapshot.** That step and every step after it play again in a new round of each, so the step runs played before stay, read as old rounds; each script gets a new `VERDIKT_STEP_RUN_ID`. The user may change the step args of a skill step for that play, kept in the step run's input. A restart is refused while a step runs, and reopens a run that ended, except a child run, which only its parent plays again ([ADR-0228](0228-a-sub-flow-is-frozen-with-its-parent-and-runs-as-a-child-run.md)). It is addressed by the step's place in the flow, which every kind of step has.

**Pause holds a run before its next step; Stop ends it, canceled.** Pause is kept in the database with the run, so it survives a restart of the app; the step under way ends as it would. Once that step ended well, Retry on it is refused: Resume goes on, and a restart plays it again in a new round. A step that failed, is held or was interrupted keeps its Retry on a paused run. Stop cancels the unfinished step runs and announces `FlowRunStoppedEvent`, on which the script module stops the script of the run; a step's session stays open.

Set aside: restarting from the flow file as it is now, which a later decision takes; a continue-on-error or a retry count in the flow file; stopping a step's session with its run.
