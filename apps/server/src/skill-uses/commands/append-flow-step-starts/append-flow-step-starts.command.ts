import { Command } from "@nestjs/cqrs";

import type { AppendFlowStepStartsResponseDto } from "~/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.response.dto";
import type { ReceivedFlowStepStart } from "~/skill-uses/database/flow-step-start.repository.port";

export interface AppendFlowStepStartsProps {
  memberId: string;
  starts: readonly ReceivedFlowStepStart[];
}

export class AppendFlowStepStartsCommand extends Command<AppendFlowStepStartsResponseDto> {
  public constructor(public readonly props: AppendFlowStepStartsProps) {
    super();
  }
}
