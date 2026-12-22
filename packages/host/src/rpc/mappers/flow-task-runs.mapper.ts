import { ListTaskRunsQuery } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.query";
import type { ListTaskRunsResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import { toTaskOutput } from "@repo/host/rpc/mappers/flow-output.mapper";
import { toRouteStop } from "@repo/host/rpc/mappers/flow-route-stop.mapper";
import { toTaskRunStep } from "@repo/host/rpc/mappers/flow-sub-flow.mapper";
import type { TaskRuns, TaskRunsInput } from "@repo/sdk";

export function toListTaskRunsQuery(input: TaskRunsInput): ListTaskRunsQuery {
  return new ListTaskRunsQuery({ taskIds: input.taskIds });
}

export function toTaskRuns(read: ListTaskRunsResponseDto): TaskRuns {
  return {
    runs: read.runs.map((run) => ({
      taskId: run.taskId,
      runId: run.runId,
      flowName: run.flowName,
      number: run.number,
      keptFrom: run.keptFrom,
      numbered: run.numbered,
      status: run.status,
      stop: toRouteStop(run).stop,
      paused: run.paused,
      stepIndex: run.stepIndex,
      stepCount: run.stepCount,
      steps: run.steps.map(toTaskRunStep),
      outputs: run.outputs.map(toTaskOutput),
      agent: run.agent,
    })),
  };
}
