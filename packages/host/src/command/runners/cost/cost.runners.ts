import type { RunnersOf } from "@repo/host/command/command-plan";
import { CostReportRunner } from "@repo/host/command/runners/cost/cost-report.runner";
import { CostShowRunner } from "@repo/host/command/runners/cost/cost-show.runner";

export const costRunners: RunnersOf<"cost"> = {
  "cost report": new CostReportRunner(),
  "cost show": new CostShowRunner(),
};
