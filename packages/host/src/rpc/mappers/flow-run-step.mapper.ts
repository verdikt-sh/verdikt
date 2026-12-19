import { AnswerStepCommand } from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import { ApproveStepCommand } from "@repo/core/modules/flow/commands/approve-step/approve-step.command";
import { RejectStepCommand } from "@repo/core/modules/flow/commands/reject-step/reject-step.command";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import type {
  AnswerStepInput,
  ApprovalSuspension,
  AskSuspension,
  FlowRunAskStep,
  FlowRunScriptStep,
  FlowRunSkillStep,
  RunStepInput,
} from "@repo/sdk";

type SuspensionDto = NonNullable<FlowRunResponseDto["suspension"]>;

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
    skill: step.skill,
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
  };
}

export function toApprovalSuspension(
  suspension: Extract<SuspensionDto, { kind: "approval" }>,
): ApprovalSuspension {
  return { kind: "approval", payload: suspension.payload };
}
