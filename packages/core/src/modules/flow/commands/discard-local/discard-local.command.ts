import { Command } from "@nestjs/cqrs";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";

export interface DiscardLocalProps {
  id: string;
}

export class DiscardLocalCommand extends Command<DiscardLocalResponseDto> {
  public constructor(public readonly props: DiscardLocalProps) {
    super();
  }
}
