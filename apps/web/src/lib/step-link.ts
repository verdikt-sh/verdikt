import type { StepTarget } from "@repo/sdk";
import { linkOptions } from "@tanstack/react-router";

export function stepLink(taskId: string, target: StepTarget) {
  return target.kind === "session"
    ? linkOptions({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId, sessionId: target.sessionId },
      })
    : linkOptions({
        to: "/tasks/$taskId/runs/$runId/steps/$seq",
        params: { taskId, runId: target.runId, seq: String(target.seq) },
      });
}
