import { Command } from "@nestjs/cqrs";
import type { CreateToolFileResponseDto } from "@repo/core/modules/tool/commands/create-tool-file/create-tool-file.response.dto";

export interface CreateToolFileProps {
  repoId: string | null;
  name: string;
}

export class CreateToolFileCommand extends Command<CreateToolFileResponseDto> {
  public constructor(public readonly props: CreateToolFileProps) {
    super();
  }
}
