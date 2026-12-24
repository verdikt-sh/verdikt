import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface ContinueStepProps {
  runId: string;
  seq: number;
}

export class ContinueStepCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: ContinueStepProps) {
    super();
  }
}
