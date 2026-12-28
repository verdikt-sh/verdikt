import type { RunnersOf } from "@repo/host/command/command-plan";
import { OutputRunner } from "@repo/host/command/runners/output/output.runner";

export const outputRunners: RunnersOf<"output"> = {
  output: new OutputRunner(),
};
