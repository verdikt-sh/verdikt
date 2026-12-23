import type { RunParentResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import type {
  SubFlowRunResponseDto,
  SubStepResponseDto,
  TaskRunStepResponseDto,
} from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import { toRouteStop } from "@repo/host/rpc/mappers/flow-route-stop.mapper";
import {
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow-steps-of-run.mapper";
import type { RunParent, SubFlowRun, SubStep, TaskRunStep } from "@repo/sdk";

export function toSubStep(step: SubStepResponseDto): SubStep {
  return {
    seq: step.seq,
    stepId: step.stepId,
    round: step.round,
    looped: step.looped,
    status: step.status,
    target:
      step.target.kind === "session"
        ? toSessionTarget(step.target)
        : toStepRunTarget(step.target),
    earlierSessionIds: step.earlierSessionIds,
    item: step.item === null ? null : { ...step.item },
    kept: step.kept,
    variants: step.variants,
    keepFailure: step.keepFailure,
    lane: step.lane,
    workspace: step.workspace,
    merge: step.merge,
    join: step.join,
    resolving: step.resolving,
    agent: step.agent,
    workflow: step.workflow,
  };
}

export function toSubFlowRun(sub: SubFlowRunResponseDto): SubFlowRun {
  return {
    runId: sub.runId,
    flowName: sub.flowName,
    status: sub.status,
    stop: toRouteStop(sub).stop,
    paused: sub.paused,
    stepIndex: sub.stepIndex,
    stepCount: sub.stepCount,
    steps: sub.steps.map(toSubStep),
  };
}

export function toTaskRunStep(step: TaskRunStepResponseDto): TaskRunStep {
  return {
    seq: step.seq,
    stepId: step.stepId,
    round: step.round,
    looped: step.looped,
    status: step.status,
    target:
      step.target.kind === "session"
        ? toSessionTarget(step.target)
        : toStepRunTarget(step.target),
    earlierSessionIds: step.earlierSessionIds,
    item: step.item === null ? null : { ...step.item },
    kept: step.kept,
    variants: step.variants,
    keepFailure: step.keepFailure,
    lane: step.lane,
    workspace: step.workspace,
    merge: step.merge,
    join: step.join,
    resolving: step.resolving,
    agent: step.agent,
    workflow: step.workflow,
    sub: step.sub === null ? null : toSubFlowRun(step.sub),
  };
}

export function toRunParent(parent: RunParentResponseDto): RunParent {
  return {
    runId: parent.runId,
    seq: parent.seq,
    flowName: parent.flowName,
    stepId: parent.stepId,
    stepIndex: parent.stepIndex,
    stepCount: parent.stepCount,
  };
}
