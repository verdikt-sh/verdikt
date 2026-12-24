import { Command } from "@nestjs/cqrs";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";
import type { ListedLocalFile } from "@repo/core/modules/flow/domain/flow/local-flow.types";

export interface DiscardNewFlowProps {
  id: string;
  files: readonly ListedLocalFile[];
}

export class DiscardNewFlowCommand extends Command<DiscardLocalResponseDto> {
  public constructor(public readonly props: DiscardNewFlowProps) {
    super();
  }
}
