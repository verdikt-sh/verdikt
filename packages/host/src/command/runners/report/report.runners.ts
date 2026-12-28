import type { RunnersOf } from "@repo/host/command/command-plan";
import { ReportCreateRunner } from "@repo/host/command/runners/report/report-create.runner";

export const reportRunners: RunnersOf<"report"> = {
  "report create": new ReportCreateRunner(),
};
