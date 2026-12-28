import type { RunnersOf } from "@repo/host/command/command-plan";
import { VersionRunner } from "@repo/host/command/runners/version/version.runner";

export const versionRunners: RunnersOf<"version"> = {
  version: new VersionRunner(),
};
