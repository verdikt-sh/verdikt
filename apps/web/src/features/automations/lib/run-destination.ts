import type { Occurrence } from "@repo/sdk";
import { automationRunTitle } from "@repo/sdk/automation-title";
import { linkOptions } from "@tanstack/react-router";

type Run = Pick<
  Occurrence,
  "id" | "automationId" | "status" | "task" | "automationName" | "namedAt"
>;

export function runDestination({
  id,
  automationId,
  status,
  task,
  automationName,
  namedAt,
}: Run) {
  if (task === null) {
    return status === "held" || status === "starting"
      ? linkOptions({
          to: "/automations/$automationId/runs/$occurrenceId",
          params: { automationId, occurrenceId: id },
        })
      : null;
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
