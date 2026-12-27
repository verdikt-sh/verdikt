import type { Occurrence } from "@repo/sdk";
import { automationRunTitle } from "@repo/sdk/automation-title";
import { linkOptions } from "@tanstack/react-router";

export function runDestination({
  task,
  automationName,
  namedAt,
}: Pick<Occurrence, "task" | "automationName" | "namedAt">) {
  if (task === null) {
    return null;
  }
  return task.place === "live"
    ? linkOptions({ to: "/tasks/$taskId", params: { taskId: task.id } })
    : linkOptions({
        to: "/archived",
        search: {
          aq: automationRunTitle(automationName, new Date(namedAt)),
          show: "runs",
        },
      });
}
