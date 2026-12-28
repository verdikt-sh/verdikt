import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { movedOr } from "@repo/host/command/run-outcome";
import { refuseEntered, refuseRerun } from "@repo/host/command/run-possible";
import { StepAnswerRunner } from "@repo/host/command/runners/step/step-answer.runner";
import { StepLogsRunner } from "@repo/host/command/runners/step/step-logs.runner";
import { StepPhasesRunner } from "@repo/host/command/runners/step/step-phases.runner";
import { StepSettleRunner } from "@repo/host/command/runners/step/step-settle.runner";
import { StepShowRunner } from "@repo/host/command/runners/step/step-show.runner";
import { StepTrustRunner } from "@repo/host/command/runners/step/step-trust.runner";
import { outputRefreshed } from "@repo/host/command/step-output";

export const stepRunners: RunnersOf<"step"> = {
  "step logs": new StepLogsRunner(),
  "step refresh": fromCard("step refresh", { after: outputRefreshed }),
  "step show": new StepShowRunner(),
  "step phases": new StepPhasesRunner(),
  "step enter": fromCard("step enter", {
    before: refuseEntered,
    after: movedOr("The value could not be entered."),
  }),
  "step rerun": fromCard("step rerun", {
    waits: true,
    before: refuseRerun,
    after: movedOr("The step could not run again."),
  }),
  "step round": fromCard("step round", {
    after: movedOr("One more round could not start."),
  }),
  "step answer": new StepAnswerRunner(),
  "step approve": new StepSettleRunner("flow.approveStep"),
  "step reject": new StepSettleRunner("flow.rejectStep"),
  "step continue": fromCard("step continue", {
    waits: true,
    after: movedOr("The step could not go on."),
  }),
  "step skip": fromCard("step skip", {
    defaults: { to: null },
    after: movedOr("The step could not be skipped."),
  }),
  "step trust": new StepTrustRunner(),
};
