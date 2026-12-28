import type { RunnersOf } from "@repo/host/command/command-plan";
import { UpdateCheckRunner } from "@repo/host/command/runners/update/update-check.runner";
import { UpdateInstallRunner } from "@repo/host/command/runners/update/update-install.runner";

export const updateRunners: RunnersOf<"update"> = {
  "update check": new UpdateCheckRunner(),
  "update install": new UpdateInstallRunner(),
};
