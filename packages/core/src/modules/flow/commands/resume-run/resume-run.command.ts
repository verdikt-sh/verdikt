import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface ResumeRunProps {
  runId: string;
}

export class ResumeRunCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: ResumeRunProps) {
    super();
  }
}
