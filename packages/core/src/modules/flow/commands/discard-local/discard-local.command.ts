import { Command } from "@nestjs/cqrs";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";
import type { ListedLocalFile } from "@repo/core/modules/flow/domain/flow/local-flow.types";

export interface DiscardLocalProps {
  id: string;
  files: readonly ListedLocalFile[];
}

export class DiscardLocalCommand extends Command<DiscardLocalResponseDto> {
  public constructor(public readonly props: DiscardLocalProps) {
    super();
  }
}
