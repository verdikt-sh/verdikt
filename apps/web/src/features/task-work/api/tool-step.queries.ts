import type { StepsOfRunRead, ToolCall } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useStepsOfRun } from "~/api/flow.queries";
import { useTaskToolCalls } from "~/api/tool-question.queries";
import { useToolCall } from "~/api/tool.queries";
import { callOfStep } from "~/features/task-work/lib/tool-step";
import { failureAt } from "~/lib/lanes";
import type { FollowedCall } from "~/lib/tool-queries";
import { taskToolCallsQuery } from "~/lib/tool-question-queries";

type StepOfTask = { taskId: string; runId: string; seq: number };

export type StepCall = {
  call: ToolCall | null;
  followed: FollowedCall | null;
  failure: string | null;
  loading: boolean;
  failed: boolean;
};

function currentAttempt(steps: StepsOfRunRead, seq: number): number {
  const played = steps?.steps
    .flatMap(({ stepRuns }) => stepRuns)
    .find((stepRun) => stepRun.seq === seq);
  return played?.attempts.at(-1)?.attempt ?? 0;
}

export function useStepToolCall({
  taskId,
  runId,
  seq,
  attempt,
}: StepOfTask & { attempt: number | null }): StepCall {
  const calls = useTaskToolCalls(taskId);
  const { steps } = useStepsOfRun(runId);
  const current = currentAttempt(steps, seq);
  const call = callOfStep(calls ?? [], { runId, seq, attempt, current });
  const { followed, failed } = useToolCall(call?.id ?? null);
  return {
    call: followed?.call ?? call,
    followed,
    failure: failureAt(steps, { seq, attempt: attempt ?? current }),
    loading: calls === null,
    failed,
  };
}

export function useToolStepMayHaveRun(
  { taskId, runId, seq }: StepOfTask,
  { isTool }: { isTool: boolean },
): boolean {
  const { data, isError } = useQuery({
    ...taskToolCallsQuery(taskId),
    enabled: isTool,
  });
  const call = callOfStep(data?.calls ?? [], {
    runId,
    seq,
    attempt: null,
    current: 0,
  });
  return isTool && (isError || (call?.startedAt ?? null) !== null);
}
