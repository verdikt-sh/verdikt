import type { Task, TaskRun } from "@repo/sdk";

import { isPickedUp } from "~/lib/picked-up-task";

export function startsStandalone(
  task: Pick<Task, "pickedUp">,
  runs: readonly TaskRun[],
): boolean {
  return runs.length > 0 || isPickedUp(task);
}

export function newSessionLabel(
  standalone: boolean,
): "New session" | "New standalone session" {
  return standalone ? "New standalone session" : "New session";
}
