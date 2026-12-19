import { Command } from "@nestjs/cqrs";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";

export interface DiscardNewFlowProps {
  id: string;
}

export class DiscardNewFlowCommand extends Command<DiscardLocalResponseDto> {
  public constructor(public readonly props: DiscardNewFlowProps) {
    super();
  }
}
