import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface SkipStepProps {
  runId: string;
  seq: number;
  to: string | null;
}

export class SkipStepCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: SkipStepProps) {
    super();
  }
}
