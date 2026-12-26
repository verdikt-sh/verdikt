---
status: accepted
---

# 0281 — A run goes on by itself after a variant kept just before a quit

A user who clicks Keep has answered the last thing the run waited for, and may close Verdikt at once. The app then stopped the keep midway and recorded it as a failure, or stopped the step after it before it had run, and turned the task off at the next start: a run with nothing left to ask never reached its end. And a script the user stopped with "Turn off" read "failed", though nothing in it had failed. It changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0193](0193-a-task-is-on-or-off-and-one-left-on-turns-off-at-start.md), "When Verdikt starts, every task left on is turned off": every one but the task of a run a kept variant leads on.
- [ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md), "At start-up, a step found running with no process is Interrupted": not the step a kept variant leads to, in the cases below.
- [ADR-0247](0247-a-flow-run-keeps-every-attempt-of-a-step-and-goes-on-without-a-failed-variant.md), "A task turned off interrupts its agent step": it interrupts a script step too, a variant or not. The page words every interrupted step "was stopped", whatever cut it.

**What a quit cuts is not a failure.** Once the host quits, nothing new starts, and the failure of a keep, of a start or of a step is not recorded: the run stays as it was, for the next start to pick up. A script that was about to run leaves no script run behind, so the next start can tell that it never began.

**A keep is finished from what it started from.** Before it writes in the worktree, the variant module marks with a run ref what the worktree held. A keep that finds that ref at the next start merges from it again, whatever the first try had already written. The ref goes when the keep ends, unless a quit made it fail.

**The next step starts by itself, in three cases.** The variant may have been kept in the run, or in a run above or below it. The keep is still pending; or the run had moved on, but its next step never began; or that step had begun and the quit came less than 5 seconds after the variant was kept. In the last case the quit opens a new attempt of the step, as Retry does, and the next start plays it. The bound keeps the rule to a quit that follows Keep: a script may already have acted, so one cut later, or by a crash, waits for Retry or Skip, and so do parallel variants cut after they began. A script that runs again gets the same `VERDIKT_STEP_RUN_ID`, as after a Retry.

**The task of such a run stays on.** Its `launch` is asked for again, since its processes went with the app. Turning it off and on again would run a `teardown` nobody asked for and show a task that is off for a moment. A paused run, or one whose task the user had turned off, stays so: its pending keep is finished, and nothing starts.

Consequences: a script cut in the first 5 seconds after a keep may do its first work twice. `StartupTurnOffService` asks the flow module which tasks go on before it turns the others off.

Rejected: holding the quit until the keep and the next step end, which has no bound; starting again every step a quit cut, since a script may already have acted; and a stored list of the runs to pick up, which the run, its attempts and its script runs already tell.
