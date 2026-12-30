import { TrustStepTestCommand } from "@repo/core/modules/flow/commands/trust-step-test/trust-step-test.command";
import { PrepareStepTestQuery } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.query";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";
import { toStartCheck } from "@repo/host/rpc/mappers/start-check.mapper";
import type {
  StepTestPlace,
  StepTestPreparedRead,
  TrustStepTestInput,
} from "@repo/sdk";

export function toPrepareStepTestQuery(
  input: StepTestPlace,
): PrepareStepTestQuery {
  return new PrepareStepTestQuery({
    flowId: input.flowId,
    stepId: input.stepId,
    orgId: input.orgId,
  });
}

export function toStepTestPreparedRead(
  prepared: PrepareStepTestResponseDto | null,
): StepTestPreparedRead {
  if (prepared === null) return null;
  return {
    script: prepared.script,
    inputs: prepared.inputs.map(({ name, value, secret }) => ({
      name,
      value,
      secret,
    })),
    argument: prepared.argument,
    from:
      prepared.from.kind === "run"
        ? { kind: "run", at: prepared.from.at.toISOString() }
        : { kind: "example" },
    check: toStartCheck(prepared.check),
  };
}

export function toTrustStepTestCommand(
  input: TrustStepTestInput,
): TrustStepTestCommand {
  return new TrustStepTestCommand({
    flowId: input.flowId,
    stepId: input.stepId,
    questions: input.questions,
  });
}
