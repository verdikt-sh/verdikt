---
status: accepted
---

# 0346 — A run again reads only the steps that still stand in the earlier run

A run again keeps the leading steps that succeeded in the earlier run ([ADR-0223](0223-a-run-again-is-a-new-flow-run-whose-kept-steps-are-copied-from-the-earlier-run.md)). It read every step run the earlier run ever recorded, and a restart leaves the ones it replaces there, as old rounds. So a question answered by mistake, whose next step was stopped before the question was asked and answered again, left a canceled step that the run again took for the first unfinished one: it played from there, with the mistaken answer, though the run had succeeded after it. This changes, in ADR-0223, "A kept step is a copy of the earlier step run, in the new run", for which steps are kept and what is copied; the rest stands.

**Only the standing plays count.** The standing plays of a run are those on the way that led it to its current step. A step run says in `flow_run_step.replaces` whether it replaces the earlier play of its step: a restart does, and so does a rerun of a step whose variants all failed, which opens a new round. The way then goes on from what preceded that earlier play. A loop replaces nothing. The run again compares the standing plays with the flow as it reads today, and copies them alone, their rounds counted afresh: a replaced play copied along would hide the good result of its step from the steps that read it.

**A run recorded before that column is read by its routes.** Its step runs hold no value there, and a step played again that the step before it does not lead to is taken for a replacement. This can only mistake a restart from the very step the run was about to play again, which it takes for a loop.

**A step the user skipped stays skipped**, with no result, unless another step of the flow names its result. The earlier run went on without it, and playing it again would play every step after it too. A script step gets the results of every earlier step on its standard input and names none, so it does not count as reading the skipped one. A skipped step whose conversation the first step to play goes on from plays again, as a kept one does.

Rejected: telling restarts from the records alone, for new runs too, since a restart and a loop can leave the same records; and marking the replaced step runs instead of the one that replaces them, which would write to steps that ended.
