import { Command } from "@nestjs/cqrs";
import type { CreateFlowFileResponseDto } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.response.dto";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface CreateFlowFileProps {
  repoId: string | null;
  level: NewFlowLevel;
  name: string;
}

export class CreateFlowFileCommand extends Command<CreateFlowFileResponseDto> {
  public constructor(public readonly props: CreateFlowFileProps) {
    super();
  }
}
