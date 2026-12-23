---
status: accepted
---

# 0247 — A flow run keeps every attempt of a step, and goes on without a failed variant

A **Retry** wrote over the step it retried: the log, the exit code and the dates of the failed play were gone. One variant that failed stopped the comparison of all the others. **Skip** always went to the step below in the file, even past a branch the flow names. A step cut by the end of the app lost its log, and an agent's step could only start from scratch. This changes parts of [ADR-0202](0202-a-flow-run-is-a-record-of-its-steps-and-events.md), [ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md), [ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md) and [ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md).

**A step run holds its attempts.** Retry stays the same step run at the same round, with the same `VERDIKT_STEP_RUN_ID`, and opens a new attempt. `flow_run_step` holds the current one and `flow_step_attempt` those before it, each with its session, status, exit code, signal, reason and dates. A step script run is keyed by its run, its `seq` and its attempt, and hangs from its step run. The page numbers rounds and attempts together, `Run 1`, `Run 2`, because a user counts plays, not kinds of plays. An attempt played before this change keeps its log, and says that how it ended was not kept when the database did not hold it.

**A failed variant is set aside.** On a step a `choose:` step reads, a variant that fails, or that the user skips, leaves the choice and the next one plays; the step fails only when no variant succeeded. The choice card still shows it, marked and not selectable, and neither a judge nor a notify script may pick it. The lanes of a `merge: all` step keep the earlier rule, since every one of them is expected in the merge.

**Skip follows `next:`.** With one way on, Skip takes it. When the way depends on the step's answer, the page asks, and `SkipStepCommand` carries the step picked. With no `next:`, it is the step below in the file. Skip on a paused run passes the step and leaves the run paused.

**An interrupted agent step can continue.** Continue reopens the session of the step in the conversation it had, in the same attempt; Retry opens a new one. It is not offered for Codex, whose step is one command that nobody can answer, nor for a script.

**A script keeps its log while it runs.** The log is written every second, and once more, as interrupted, when the host quits. A crash loses at most the last second.

**A launch the app stopped in leaves nothing.** A launch saves the flow run, then the session, then the task, each through its own module, so no transaction covers the three. At start-up, before anything is recovered, the runs and the never started sessions of a task that was never kept are deleted, and a task kept without its worktree reads as interrupted, with its retry.

**The database stores each fact once.** `flow_event` goes: no code ever read it, and the attempts hold the dates it repeated. `flow_ref`, a JSON text, becomes the columns `flow_level` and `flow_repo_path` beside `flow_name`; `flow_run.created_at`, always equal to `started_at`, goes; a script run no longer copies the task and the round of its step run. Migration `0066-attach-attempts-to-their-step` copies every table into its new form. On the server, `flow_step_start` names its run and its step as `skill_use` does, `flow_run`, `flow_step` and `flow_steps`; the wire contract does not change, so a released app keeps sending. While a deploy rolls, an older server refuses the batches of step starts, and the app sends them again.

Rejected: a new step run for each Retry, which would change the `seq` of every later step and give a script a new `VERDIKT_STEP_RUN_ID`; keeping `flow_event` as the history, which would store the same dates twice and hold neither a log nor a session; one transaction across the task, session and flow modules, whose tables ADR-0017 keeps apart.
