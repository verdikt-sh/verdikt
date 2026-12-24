import type { StepTarget } from "@repo/sdk";
import { linkOptions } from "@tanstack/react-router";

export type StepSearch = { attempt?: number };

export function validateStepSearch(
  search: Record<string, unknown>,
): StepSearch {
  const { attempt } = search;
  return typeof attempt === "number" &&
    Number.isInteger(attempt) &&
    attempt >= 0
    ? { attempt }
    : {};
}

export function attemptLink(
  taskId: string,
  { target, attempt }: { target: StepTarget; attempt: number | null },
) {
  return target.kind === "session"
    ? linkOptions({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId, sessionId: target.sessionId },
      })
    : linkOptions({
        to: "/tasks/$taskId/runs/$runId/steps/$seq",
        params: { taskId, runId: target.runId, seq: String(target.seq) },
        search: attempt === null ? {} : { attempt },
      });
}

export function stepLink(taskId: string, target: StepTarget) {
  return attemptLink(taskId, { target, attempt: null });
}
