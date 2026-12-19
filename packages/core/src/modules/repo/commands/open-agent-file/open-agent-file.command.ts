import { Command } from "@nestjs/cqrs";
import type { OpenAgentFileResponseDto } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.response.dto";

export interface OpenAgentFileProps {
  repoId: string;
  path: string;
}

export class OpenAgentFileCommand extends Command<OpenAgentFileResponseDto> {
  public constructor(public readonly props: OpenAgentFileProps) {
    super();
  }
}
