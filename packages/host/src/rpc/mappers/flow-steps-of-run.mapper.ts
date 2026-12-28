import type { StepTarget as StepTargetDto } from "@repo/core/modules/flow/flow.service";
import { GetStepsOfRunQuery } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.query";
import type { StepsOfRunResponseDto } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.response.dto";
import { toStepOutput } from "@repo/host/rpc/mappers/flow-output.mapper";
import type {
  StepsOfRunInput,
  StepsOfRunRead,
  SessionTarget,
  StepRunTarget,
} from "@repo/sdk";

export function toGetStepsOfRunQuery(
  input: StepsOfRunInput,
): GetStepsOfRunQuery {
  return new GetStepsOfRunQuery({ runId: input.runId });
}

export function toSessionTarget(
  next: Extract<StepTargetDto, { kind: "session" }>,
): SessionTarget {
  return { kind: "session", sessionId: next.sessionId };
}

export function toStepRunTarget(
  next: Extract<StepTargetDto, { kind: "step" }>,
): StepRunTarget {
  return { kind: "step", runId: next.runId, seq: next.seq };
}

export function toStepsOfRun(
  read: StepsOfRunResponseDto | null,
): StepsOfRunRead {
  if (read === null) {
    return null;
  }
  return {
    startedAt: read.startedAt,
    source: read.source === null ? null : { ...read.source },
    inputs: read.inputs.map(({ name, value }) => ({ name, value })),
    steps: read.steps.map((step) => ({
      id: step.id,
      kind: step.kind,
      does: step.does,
      next: step.next.map((edge) => ({
        answer: edge.answer,
        to: edge.to,
        taken: edge.taken,
      })),
      status: step.status,
      session: step.session,
      max: step.max,
      agent: step.agent,
      stepRuns: step.stepRuns.map((stepRun) => ({
        seq: stepRun.seq,
        stepId: stepRun.stepId,
        round: stepRun.round,
        looped: stepRun.looped,
        status: stepRun.status,
        target:
          stepRun.target.kind === "session"
            ? toSessionTarget(stepRun.target)
            : toStepRunTarget(stepRun.target),
        earlierSessionIds: stepRun.earlierSessionIds,
        item: stepRun.item,
        kept: stepRun.kept,
        variants: stepRun.variants,
        keepFailure: stepRun.keepFailure,
        lane: stepRun.lane,
        workspace: stepRun.workspace,
        merge: stepRun.merge,
        join: stepRun.join,
        resolving: stepRun.resolving,
        agent: stepRun.agent,
        workflow: stepRun.workflow,
        outputs: stepRun.outputs.map(toStepOutput),
        answer: stepRun.answer,
        startedAt: stepRun.startedAt,
        endedAt: stepRun.endedAt,
        attempts: stepRun.attempts.map((one) => ({
          attempt: one.attempt,
          sessionId: one.sessionId,
          status: one.status,
          failure: one.failure,
          exitCode: one.exitCode,
          signal: one.signal,
          startedAt: one.startedAt,
          endedAt: one.endedAt,
        })),
      })),
    })),
  };
}
