import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import { toRouteStop } from "@repo/host/rpc/mappers/flow-route-stop.mapper";
import {
  toAskSuspension,
  toApprovalSuspension,
  toChoiceSuspension,
  toFlowRunAskStep,
  toFlowRunChooseStep,
  toFlowRunMergeStep,
  toMergeConflict,
  toFlowRunFlowStep,
  toFlowRunScriptStep,
  toFlowRunSkillStep,
  toFlowRunToolStep,
  toFlowRunWorkflowStep,
  toRecordedAnswer,
} from "@repo/host/rpc/mappers/flow-run-step.mapper";
import {
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow-steps-of-run.mapper";
import { toRunParent } from "@repo/host/rpc/mappers/flow-sub-flow.mapper";
import type { FlowRun, FlowRunRead, SkipTarget } from "@repo/sdk";

function toSkipTarget({
  to,
  does,
  stepIndex,
  answers,
}: NonNullable<FlowRunResponseDto["skipTo"]>[number]): SkipTarget {
  return { to, does, stepIndex, answers };
}

export function toFlowRun(run: FlowRunResponseDto): FlowRun {
  return {
    runId: run.runId,
    status: run.status,
    flowName: run.flowName,
    source: run.source === null ? null : { ...run.source },
    steps: run.steps.map((step) =>
      step.kind === "script"
        ? toFlowRunScriptStep(step)
        : step.kind === "tool"
          ? toFlowRunToolStep(step)
          : step.kind === "ask"
            ? toFlowRunAskStep(step)
            : step.kind === "choose"
              ? toFlowRunChooseStep(step)
              : step.kind === "merge"
                ? toFlowRunMergeStep(step)
                : step.kind === "flow"
                  ? toFlowRunFlowStep(step)
                  : step.kind === "workflow"
                    ? toFlowRunWorkflowStep(step)
                    : toFlowRunSkillStep(step),
    ),
    seq: run.seq,
    stepIndex: run.stepIndex,
    round: run.round,
    missing: [...run.missing],
    stop: toRouteStop(run).stop,
    paused: run.paused,
    conflict: run.conflict === null ? null : toMergeConflict(run.conflict),
    suspension:
      run.suspension === null
        ? null
        : run.suspension.kind === "ask"
          ? toAskSuspension(run.suspension)
          : run.suspension.kind === "choice"
            ? toChoiceSuspension(run.suspension)
            : toApprovalSuspension(run.suspension),
    answer: run.answer === null ? null : toRecordedAnswer(run.answer),
    done: run.done,
    upcoming: run.upcoming,
    next:
      run.next === null
        ? null
        : run.next.kind === "session"
          ? toSessionTarget(run.next)
          : toStepRunTarget(run.next),
    parent: run.parent === null ? null : toRunParent(run.parent),
    continues: run.continues,
    skipTo: run.skipTo?.map(toSkipTarget) ?? null,
    reruns: [...run.reruns],
  };
}

export function toFlowRunRead(run: FlowRunResponseDto | null): FlowRunRead {
  if (run === null) {
    return null;
  }
  return {
    runId: run.runId,
    status: run.status,
    flowName: run.flowName,
    source: run.source === null ? null : { ...run.source },
    steps: toFlowRun(run).steps,
    seq: run.seq,
    stepIndex: run.stepIndex,
    round: run.round,
    missing: [...run.missing],
    stop: toRouteStop(run).stop,
    paused: run.paused,
    conflict: run.conflict === null ? null : toMergeConflict(run.conflict),
    suspension:
      run.suspension === null
        ? null
        : run.suspension.kind === "ask"
          ? toAskSuspension(run.suspension)
          : run.suspension.kind === "choice"
            ? toChoiceSuspension(run.suspension)
            : toApprovalSuspension(run.suspension),
    answer: run.answer === null ? null : toRecordedAnswer(run.answer),
    done: run.done,
    upcoming: run.upcoming,
    next:
      run.next === null
        ? null
        : run.next.kind === "session"
          ? toSessionTarget(run.next)
          : toStepRunTarget(run.next),
    parent: run.parent === null ? null : toRunParent(run.parent),
    continues: run.continues,
    skipTo: run.skipTo?.map(toSkipTarget) ?? null,
    reruns: [...run.reruns],
  };
}
