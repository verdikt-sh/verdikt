import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import type { CreateFlowFileResponseDto } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.response.dto";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";
import { OpenInService } from "@repo/core/modules/open-in/open-in.service";

@CommandHandler(CreateFlowFileCommand)
@Injectable()
export class CreateFlowFileCommandHandler implements ICommandHandler<CreateFlowFileCommand> {
  public constructor(
    private readonly newFlows: FlowNewService,
    private readonly openIn: OpenInService,
  ) {}

  public async execute({
    props,
  }: CreateFlowFileCommand): Promise<CreateFlowFileResponseDto> {
    const target = await this.newFlows.createEmpty(props);
    const opened = await this.openIn.openInEditor({
      path: join(target.dir, target.path),
    });
    return { id: target.id, opened };
  }
}
