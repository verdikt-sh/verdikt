import type { QueryClient } from "@tanstack/react-query";

import {
  flowRunStepQuery,
  stepScriptRunQuery,
  taskRunsQuery,
} from "~/lib/host-queries";

type StepPage = {
  taskId: string;
  runId: string;
  seq: number;
  attempt: number | null;
};

export async function readStepPage(
  queryClient: QueryClient,
  { taskId, runId, seq, attempt }: StepPage,
): Promise<void> {
  await Promise.allSettled([
    queryClient.query(flowRunStepQuery(runId, seq)),
    queryClient.query(stepScriptRunQuery({ runId, seq, attempt })),
    queryClient.query(taskRunsQuery([taskId])),
  ]);
}
