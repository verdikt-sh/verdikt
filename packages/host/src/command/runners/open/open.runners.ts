import type { RunnersOf } from "@repo/host/command/command-plan";
import { OpenFileRunner } from "@repo/host/command/runners/open/open-file.runner";
import { OpenListRunner } from "@repo/host/command/runners/open/open-list.runner";
import { OpenMoveRunner } from "@repo/host/command/runners/open/open-move.runner";
import { OpenSetRunner } from "@repo/host/command/runners/open/open-set.runner";
import { OpenTaskRunner } from "@repo/host/command/runners/open/open-task.runner";

export const openRunners: RunnersOf<"open"> = {
  "open list": new OpenListRunner(),
  "open set": new OpenSetRunner(),
  "open move": new OpenMoveRunner(),
  "open task": new OpenTaskRunner(),
  "open file": new OpenFileRunner(),
};
