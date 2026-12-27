import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/flow.service";
import type { RunAgainInput } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";

export interface RunFlowAgainProps extends RunAgainInput {
  withoutTools: readonly string[];
  askToolsOf: readonly string[];
}

export class RunFlowAgainCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: RunFlowAgainProps) {
    super();
  }
}
