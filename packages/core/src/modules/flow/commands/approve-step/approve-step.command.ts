import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface ApproveStepProps {
  runId: string;
  seq: number;
}

export class ApproveStepCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: ApproveStepProps) {
    super();
  }
}
