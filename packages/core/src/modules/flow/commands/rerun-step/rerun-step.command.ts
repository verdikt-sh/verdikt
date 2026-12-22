import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface RerunStepProps {
  runId: string;
  seq: number;
}

export class RerunStepCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: RerunStepProps) {
    super();
  }
}
