import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import {
  toAskSuspension,
  toApprovalSuspension,
  toChoiceSuspension,
  toFlowRunAskStep,
  toFlowRunChooseStep,
  toFlowRunMergeStep,
  toFlowRunFlowStep,
  toFlowRunScriptStep,
  toFlowRunSkillStep,
  toFlowRunWorkflowStep,
  toRecordedAnswer,
} from "@repo/host/rpc/mappers/flow-run-step.mapper";
import {
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow-steps-of-run.mapper";
import { toRunParent } from "@repo/host/rpc/mappers/flow-sub-flow.mapper";
import type {
  AnswerStop,
  FailedStop,
  FlowRun,
  FlowRunRead,
  LimitStop,
  NeedsStop,
  PausedStop,
} from "@repo/sdk";

type StopDto<K> = Extract<NonNullable<FlowRunResponseDto["stop"]>, { kind: K }>;

export function toFlowRun(run: FlowRunResponseDto): FlowRun {
  return {
    runId: run.runId,
    status: run.status,
    flowName: run.flowName,
    source: run.source === null ? null : { ...run.source },
    steps: run.steps.map((step) =>
      step.kind === "script"
        ? toFlowRunScriptStep(step)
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
    stop:
      run.stop === null
        ? null
        : run.stop.kind === "answer"
          ? toAnswerStop(run.stop)
          : run.stop.kind === "limit"
            ? toLimitStop(run.stop)
            : run.stop.kind === "needs"
              ? toNeedsStop(run.stop)
              : run.stop.kind === "failed"
                ? toFailedStop()
                : toPausedStop(),
    paused: run.paused,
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
    stop:
      run.stop === null
        ? null
        : run.stop.kind === "answer"
          ? toAnswerStop(run.stop)
          : run.stop.kind === "limit"
            ? toLimitStop(run.stop)
            : run.stop.kind === "needs"
              ? toNeedsStop(run.stop)
              : run.stop.kind === "failed"
                ? toFailedStop()
                : toPausedStop(),
    paused: run.paused,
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
  };
}

export function toAnswerStop(stop: StopDto<"answer">): AnswerStop {
  return { kind: "answer", answer: stop.answer };
}

export function toLimitStop(stop: StopDto<"limit">): LimitStop {
  return { kind: "limit", max: stop.max, target: stop.target };
}

export function toFailedStop(): FailedStop {
  return { kind: "failed" };
}

export function toNeedsStop(stop: StopDto<"needs">): NeedsStop {
  return { kind: "needs", steps: [...stop.steps] };
}

export function toPausedStop(): PausedStop {
  return { kind: "paused" };
}
