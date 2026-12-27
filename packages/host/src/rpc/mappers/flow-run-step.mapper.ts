import { AnswerStepCommand } from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import { ApproveStepCommand } from "@repo/core/modules/flow/commands/approve-step/approve-step.command";
import { RejectStepCommand } from "@repo/core/modules/flow/commands/reject-step/reject-step.command";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import { GetWorkflowPhasesQuery } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.query";
import type { WorkflowPhaseResponseDto } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.response.dto";
import type {
  AnswerStepInput,
  ApprovalSuspension,
  AskSuspension,
  ChoiceSuspension,
  FlowRunAskStep,
  FlowRunScriptStep,
  FlowRunSkillStep,
  FlowRunToolStep,
  FlowRunChooseStep,
  FlowRunMergeStep,
  MergeConflict,
  FlowRunFlowStep,
  FlowRunWorkflowStep,
  RunStepInput,
  RecordedAnswer,
  WorkflowPhases,
} from "@repo/sdk";

type SuspensionDto = NonNullable<FlowRunResponseDto["suspension"]>;

export function toFlowRunWorkflowStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "workflow" }>,
): FlowRunWorkflowStep {
  return {
    kind: "workflow",
    workflow: step.workflow,
    args: step.args,
    prompt: step.prompt,
    transition: step.transition,
    status: step.status,
    round: step.round,
  };
}

export function toGetWorkflowPhasesQuery(
  input: RunStepInput,
): GetWorkflowPhasesQuery {
  return new GetWorkflowPhasesQuery({ runId: input.runId, seq: input.seq });
}

export function toWorkflowPhases(
  phases: readonly WorkflowPhaseResponseDto[],
): WorkflowPhases {
  return {
    phases: phases.map((phase) => ({
      index: phase.index,
      title: phase.title,
      status: phase.status,
      agents: phase.agents.map((agent) => ({
        label: agent.label,
        status: agent.status,
      })),
    })),
  };
}

export function toAnswerStepCommand(input: AnswerStepInput): AnswerStepCommand {
  return new AnswerStepCommand({
    runId: input.runId,
    seq: input.seq,
    answer: input.answer,
    fields: { ...input.fields },
  });
}

export function toApproveStepCommand(input: RunStepInput): ApproveStepCommand {
  return new ApproveStepCommand({ runId: input.runId, seq: input.seq });
}

export function toRejectStepCommand(input: RunStepInput): RejectStepCommand {
  return new RejectStepCommand({ runId: input.runId, seq: input.seq });
}

export function toFlowRunSkillStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "skill" }>,
): FlowRunSkillStep {
  return {
    kind: "skill",
    id: step.id,
    skill: step.skill,
    version: step.version === null ? null : { ...step.version },
    args: step.args,
    prompt: step.prompt,
    transition: step.transition,
    status: step.status,
    round: step.round,
  };
}

export function toFlowRunScriptStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "script" }>,
): FlowRunScriptStep {
  return {
    kind: "script",
    id: step.id,
    path: step.path,
    transition: step.transition,
    outputs: step.outputs,
    status: step.status,
    round: step.round,
  };
}

export function toFlowRunToolStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "tool" }>,
): FlowRunToolStep {
  return {
    kind: "tool",
    id: step.id,
    tool: step.tool,
    with: step.with === null ? null : { ...step.with },
    arguments: step.arguments === null ? null : [...step.arguments],
    confirm: step.confirm,
    transition: step.transition,
    outputs: step.outputs,
    status: step.status,
    round: step.round,
  };
}

export function toFlowRunAskStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "ask" }>,
): FlowRunAskStep {
  return {
    kind: "ask",
    id: step.id,
    question: step.question,
    transition: step.transition,
    status: step.status,
    round: step.round,
  };
}

export function toFlowRunChooseStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "choose" }>,
): FlowRunChooseStep {
  return {
    kind: "choose",
    id: step.id,
    question: step.question,
    variants: step.variants,
    transition: step.transition,
    status: step.status,
    round: step.round,
  };
}

export function toFlowRunMergeStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "merge" }>,
): FlowRunMergeStep {
  return {
    kind: "merge",
    id: step.id,
    transition: step.transition,
    status: step.status,
    round: step.round,
  };
}

export function toMergeConflict(
  conflict: NonNullable<FlowRunResponseDto["conflict"]>,
): MergeConflict {
  return {
    seq: conflict.seq,
    lane: conflict.lane,
    leavable: conflict.leavable,
  };
}

export function toFlowRunFlowStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "flow" }>,
): FlowRunFlowStep {
  return {
    kind: "flow",
    id: step.id,
    flow: step.flow,
    foreach: step.foreach,
    transition: step.transition,
    outputs: { ...step.outputs },
    status: step.status,
    round: step.round,
  };
}

export function toAskSuspension(
  suspension: Extract<SuspensionDto, { kind: "ask" }>,
): AskSuspension {
  return {
    kind: "ask",
    question: suspension.question,
    fields: suspension.fields.map((field) => ({
      name: field.name,
      type: field.type,
      label: field.label,
      required: field.required,
      options: [...field.options],
    })),
    buttons: [...suspension.buttons],
    continues: suspension.continues,
    notify:
      suspension.notify === null
        ? null
        : {
            script: suspension.notify.script,
            failed: suspension.notify.failed,
          },
  };
}

export function toApprovalSuspension(
  suspension: Extract<SuspensionDto, { kind: "approval" }>,
): ApprovalSuspension {
  return {
    kind: "approval",
    payload: suspension.payload,
    notify:
      suspension.notify === null
        ? null
        : {
            script: suspension.notify.script,
            failed: suspension.notify.failed,
          },
  };
}

export function toChoiceSuspension(
  suspension: Extract<SuspensionDto, { kind: "choice" }>,
): ChoiceSuspension {
  return {
    kind: "choice",
    question: suspension.question,
    variants: suspension.variants.map((variant) => ({
      label: variant.label,
      kind: variant.kind,
      agent: variant.agent,
      flow: variant.flow,
      stepCount: variant.stepCount,
      durationMs: variant.durationMs,
      rank: variant.rank,
      score: variant.score,
      why: [...variant.why],
      dir: variant.dir,
      ruledOut: variant.ruledOut,
    })),
    suggested: suspension.suggested,
    reasons: [...suspension.reasons],
    variantStep: suspension.variantStep,
    notify:
      suspension.notify === null
        ? null
        : {
            script: suspension.notify.script,
            failed: suspension.notify.failed,
          },
  };
}

export function toRecordedAnswer(
  answer: NonNullable<FlowRunResponseDto["answer"]>,
): RecordedAnswer {
  return {
    kind: answer.kind,
    by: answer.by,
    via: answer.via,
    note: answer.note,
    script: answer.script,
    choice: answer.choice,
    at: answer.at.toISOString(),
  };
}
