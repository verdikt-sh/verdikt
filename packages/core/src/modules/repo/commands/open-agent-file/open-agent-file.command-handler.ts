import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { OpenInService } from "@repo/core/modules/open-in/open-in.service";
import { OpenAgentFileCommand } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.command";
import type { OpenAgentFileResponseDto } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.response.dto";
import { AGENT_FILES } from "@repo/core/modules/repo/domain/agent-file/agent-file.catalog";
import { RepoService } from "@repo/core/modules/repo/repo.service";

@CommandHandler(OpenAgentFileCommand)
@Injectable()
export class OpenAgentFileCommandHandler implements ICommandHandler<OpenAgentFileCommand> {
  public constructor(
    private readonly repos: RepoService,
    private readonly openIn: OpenInService,
  ) {}

  public async execute({
    props,
  }: OpenAgentFileCommand): Promise<OpenAgentFileResponseDto> {
    if (!AGENT_FILES.includes(props.path)) {
      throw new ArgumentInvalidException("this path is not an agent file", {
        metadata: { path: props.path },
      });
    }
    const { root } = await this.repos.get(props.repoId);
    return this.openIn.openInEditor({
      path: join(root, props.path),
      cwd: root,
    });
  }
}
