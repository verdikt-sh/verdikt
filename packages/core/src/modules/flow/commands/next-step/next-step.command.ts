import { Command } from "@nestjs/cqrs";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

export interface NextStepProps {
  sessionId: string;
  fromStep: number;
}

export class NextStepCommand extends Command<FlowRunResponseDto> {
  public constructor(public readonly props: NextStepProps) {
    super();
  }
}
