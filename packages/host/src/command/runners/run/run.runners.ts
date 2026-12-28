import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { mergeTakenBack, movedOr } from "@repo/host/command/run-outcome";
import { RunAgainRunner } from "@repo/host/command/runners/run/run-again.runner";
import { RunCodeRunner } from "@repo/host/command/runners/run/run-code.runner";
import { RunConflictRunner } from "@repo/host/command/runners/run/run-conflict.runner";
import { RunDiffRunner } from "@repo/host/command/runners/run/run-diff.runner";
import { RunListRunner } from "@repo/host/command/runners/run/run-list.runner";
import { RunLogsRunner } from "@repo/host/command/runners/run/run-logs.runner";
import { RunNextRunner } from "@repo/host/command/runners/run/run-next.runner";
import { RunRestartRunner } from "@repo/host/command/runners/run/run-restart.runner";
import { RunShowRunner } from "@repo/host/command/runners/run/run-show.runner";
import { RunWatchRunner } from "@repo/host/command/runners/run/run-watch.runner";
import { RunWorkFromRunner } from "@repo/host/command/runners/run/run-work-from.runner";

export const runRunners: RunnersOf<"run"> = {
  "run logs": new RunLogsRunner(),
  "run list": new RunListRunner(),
  "run show": new RunShowRunner(),
  "run watch": new RunWatchRunner(),
  "run next": new RunNextRunner(),
  "run code": new RunCodeRunner(),
  "run diff": new RunDiffRunner(),
  "run work-from": new RunWorkFromRunner(),
  "run restart": new RunRestartRunner(),
  "run pause": fromCard("run pause", {
    after: movedOr("The flow could not be paused."),
  }),
  "run resume": fromCard("run resume", {
    after: movedOr("The flow could not be resumed."),
  }),
  "run again": new RunAgainRunner(),
  "run stop": fromCard("run stop", {
    after: movedOr("The flow could not be stopped."),
  }),
  "run leave-out": fromCard("run leave-out", {
    after: movedOr("The lane could not be left out."),
  }),
  "run conflict": new RunConflictRunner(),
  "run put-back-merge": fromCard("run put-back-merge", {
    after: mergeTakenBack,
  }),
  "run choose-version": fromCard("run choose-version", {
    after: movedOr("The version could not be written."),
  }),
};
