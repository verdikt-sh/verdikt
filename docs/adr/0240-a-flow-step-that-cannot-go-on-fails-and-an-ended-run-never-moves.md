---
status: accepted
---

# 0240 — A flow step that cannot go on fails, and an ended run never moves

A flow run could read running for ever. When the claude of a step ended while Verdikt was open, nothing told the run, since a gone session was only looked for at start-up ([ADR-0202](0202-a-flow-run-is-a-record-of-its-steps-and-events.md)). When the engine itself failed, a session that could not be created or a sub-flow that could not start, the error went to the log and the run stayed as it was, or went back to the step before with nothing said. And a run read, then stopped by the user, then saved from the first read, came back to life.

**The end of a session fails the step it plays.** The session module publishes `SessionEndedEvent` with how the program ended, or with no exit when the session was turned off. A step still running fails, and the run waits on a failed stop, which Retry, Skip and Restart leave ([ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md)). A step that waits for the user keeps waiting, since its conversation can be resumed; a workflow step fails even then, since its workflow lived in that session. Nothing is published when the app quits: the step is found interrupted at the next start, as before. Codex ends its session with each reply, so a clean exit still ends the reply, and any other exit now ends the session without a reply, where [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md) ended the reply with no message and left the step waiting.

**An error of the engine is a step failure.** Each place that starts or moves a step fails it when it cannot, with a reason the user reads next to the step, and logs the error with the id of the run. A next step whose session cannot be created is therefore kept, failed, instead of being taken back as ADR-0202 had it: Retry starts that step, and not the one before it. Start-up still takes back a step the app left before its session was created, never one that failed. Only an approval goes on failing towards the person who gave it, whose step stays suspended.

**A run that is over changes only on a restart.** The aggregate refuses every other move out of success, failed and canceled, so a late answer of a step cannot reopen a stopped run.

**A run is saved from its latest version only.** Every save goes through the queue of its run, and the row carries a version that a save must follow, or it is refused as stale. The queue alone would hold in one host; the version also catches a save that forgets the queue. A run key is unique in its task, taken in the task's own queue as one more than the highest key it holds, where [ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md) counted the runs of the task.

**A skipped step run says so itself.** It keeps the date it was skipped, so a step canceled by a Stop or a refused approval no longer reads as skipped once its run is restarted; ADR-0216 told them apart by the status of the run.

Set aside: retrying a failed step by itself, which ADR-0216 rules out; a status for a step the engine failed, apart from a step whose work failed, since the user leaves both the same way.
