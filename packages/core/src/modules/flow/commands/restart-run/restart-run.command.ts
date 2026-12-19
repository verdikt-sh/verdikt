import { Command } from "@nestjs/cqrs";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface RestartRunProps {
  runId: string;
  index: number;
  args: string | null;
}

export class RestartRunCommand extends Command<StepTarget | null> {
  public constructor(public readonly props: RestartRunProps) {
    super();
  }
}
