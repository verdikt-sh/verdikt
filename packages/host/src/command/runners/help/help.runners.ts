import type { RunnersOf } from "@repo/host/command/command-plan";
import { HelpRunner } from "@repo/host/command/runners/help/help.runner";

export const helpRunners: RunnersOf<"help"> = {
  help: new HelpRunner(),
};
