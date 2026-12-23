---
status: accepted
---

# 0247 — A flow run keeps every attempt of a step, and goes on without a failed variant

A **Retry** wrote over the step it retried: the log, the exit code and the dates of the failed play were gone. One variant that failed stopped the comparison of all the others. **Skip** always went to the step below in the file, even past a branch the flow names. A step cut by the end of the app lost its log, and an agent's step could only start from scratch. It changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0202](0202-a-flow-run-is-a-record-of-its-steps-and-events.md), "A run is one row, its steps and its events are rows of their own": the events go and the attempts come.
- [ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md), on the record of a step script run: one per attempt, not one per round.
- [ADR-0211](0211-a-foreach-step-plays-one-item-run-after-the-other-under-its-step-run.md), "The step's outputs are the list of its items' outputs": a failed item no longer fails a foreach step that a `choose:` step reads.
- [ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md), "A failed step stops its run; the run does not fail" and "At start-up, a step found running with no process is Interrupted": where Skip goes, a failed variant, and Continue.
- [ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md), "After each variant, whatever its end, its changes are set aside and the worktree goes back to the start": the next variant plays after a failed one too.
- [ADR-0228](0228-a-sub-flow-is-frozen-with-its-parent-and-runs-as-a-child-run.md), "Each pass or item runs as a child run linked to its step": a sub-flow played as a variant no longer holds on a failed step, its run ends failed.

**A step run holds its attempts.** Retry stays the same step run at the same round, with the same `VERDIKT_STEP_RUN_ID`, and opens a new attempt. `flow_run_step` holds the current one and `flow_step_attempt` those before it, each with its session, status, exit code, signal, reason and dates. A step script run is keyed by its run, its `seq` and its attempt, and hangs from its step run. The page numbers rounds and attempts together, `Run 1`, `Run 2`, because a user counts plays, not kinds of plays. The attempt before the last Retry of an older app takes how it ended from the event that told it, and says that how it ended was not kept when the database did not hold it.

**A failed variant is ruled out, and the others go on.** On a step a `choose:` step reads, a variant that fails, or that the user skips, leaves the choice and the next one plays; the step fails only when no variant succeeded. The choice card still shows it, marked "set aside" and not selectable, and neither a judge nor a notify script may pick it. The lanes of a `merge: all` step keep the earlier rule, since every one of them is expected in the merge. A variant that is a sub-flow is ruled out as soon as one of its steps fails: its child run ends failed, since nobody would retry a step of a variant the comparison has left. A task turned off in the middle of a variant rules none out: that variant reads Interrupted, and goes on with Continue or Retry. When every variant failed, Retry and Skip of the `flow:` step show on the sub-steps, since that step has no page of its own.

**Skip follows `next:`.** With one way on, Skip takes it. When the way depends on the step's answer, the page asks, and `SkipStepCommand` carries the step picked. With no `next:`, it is the step below in the file. Skip on a variant passes that variant alone, and a variant that ended has no Skip; when every other variant was skipped, Skip on the last one passes the step, so it asks the same question. Skip on a paused run passes the step and leaves the run paused.

**An interrupted agent step can continue.** Continue reopens the session of the step in the conversation it had, in the same attempt; Retry opens a new one. It is not offered for Codex, whose step is one command that nobody can answer, nor for a script. It is not offered either when the agent stopped before its conversation began, or when that conversation is gone: Retry starts one. A Retry cut before its session was created reads as interrupted, with the earlier attempts kept.

**A script keeps its log while it runs.** The log is written every second, and once more, as interrupted, when the host quits. A crash loses at most the last second.

**The last reply of an agent is in its conversation.** Claude Code reports the end of a reply a moment before it writes that reply in its conversation file, so a step that goes on by itself could close the session first. Turning a session off waits, 5 seconds at most, until the file holds it.

**A launch the app stopped in leaves nothing.** A launch saves the flow run, then the session, then the task, each through its own module, so no transaction covers the three. At start-up, before anything is recovered, the runs and the never started sessions of a task that was never kept are deleted, and a task kept without its worktree reads as interrupted, with its retry.

**The database stores each fact once.** `flow_event` goes: no code ever read it, and the attempts hold the dates it repeated. `flow_ref`, a JSON text, becomes the columns `flow_level` and `flow_repo_path` beside `flow_name`; `flow_run.created_at`, always equal to `started_at`, goes; a script run no longer copies the task and the round of its step run. Migration `0066-attach-attempts-to-their-step` copies every table into its new form. On the server, `flow_step_start` names its run and its step as `skill_use` does, `flow_run`, `flow_step` and `flow_steps`; the wire contract does not change, so a released app keeps sending. While a deploy rolls, an older server refuses the batches of step starts, and the app sends them again, and its flow figures fail until it is replaced.

Rejected: a new step run for each Retry, which would change the `seq` of every later step and give a script a new `VERDIKT_STEP_RUN_ID`; keeping `flow_event` as the history, which would store the same dates twice and hold neither a log nor a session; one transaction across the task, session and flow modules, whose tables ADR-0017 keeps apart.
