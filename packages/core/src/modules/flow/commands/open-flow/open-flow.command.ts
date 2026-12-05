import { Command } from "@nestjs/cqrs";
import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";

export interface OpenFlowProps {
  id: string;
}

export class OpenFlowCommand extends Command<OpenFlowResponseDto> {
  public constructor(public readonly props: OpenFlowProps) {
    super();
  }
}
