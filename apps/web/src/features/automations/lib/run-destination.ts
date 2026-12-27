import type { Occurrence } from "@repo/sdk";
import { linkOptions } from "@tanstack/react-router";

type Run = Pick<Occurrence, "id" | "automationId" | "status" | "task">;

export function runDestination({ id, automationId, status, task }: Run) {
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
        to: "/archived/tasks/$archivedTaskId",
        params: { archivedTaskId: task.id },
        search: { from: "automation" },
      });
}
