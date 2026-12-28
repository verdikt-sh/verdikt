import type { RunnersOf } from "@repo/host/command/command-plan";
import { FrictionRunner } from "@repo/host/command/runners/friction/friction.runner";

export const frictionRunners: RunnersOf<"friction"> = {
  friction: new FrictionRunner(),
};
