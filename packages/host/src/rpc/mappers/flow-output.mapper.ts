import { EnterStepOutputCommand } from "@repo/core/modules/flow/commands/enter-step-output/enter-step-output.command";
import type {
  StepOutputResponseDto,
  TaskOutputResponseDto,
} from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import type {
  EnterOutputInput,
  StepHandled,
  StepOutput,
  TaskOutput,
} from "@repo/sdk";

export function toEnterStepOutputCommand(
  input: EnterOutputInput,
): EnterStepOutputCommand {
  return new EnterStepOutputCommand({
    runId: input.runId,
    seq: input.seq,
    key: input.key,
    value: input.value,
  });
}

export function toStepHandled(handled: boolean): StepHandled {
  return { handled };
}

export function toStepOutput(output: StepOutputResponseDto): StepOutput {
  return {
    key: output.key,
    value: output.value,
    type: output.type,
    refresh: output.refresh,
    show: output.show,
  };
}

export function toTaskOutput(output: TaskOutputResponseDto): TaskOutput {
  return {
    key: output.key,
    value: output.value,
    type: output.type,
    refresh: output.refresh,
    show: output.show,
    seq: output.seq,
    stepId: output.stepId,
    stepIndex: output.stepIndex,
  };
}
