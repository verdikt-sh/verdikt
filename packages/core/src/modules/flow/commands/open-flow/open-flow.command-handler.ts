import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { OpenFlowCommand } from "@repo/core/modules/flow/commands/open-flow/open-flow.command";
import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { OpenInService } from "@repo/core/modules/open-in/open-in.service";

@CommandHandler(OpenFlowCommand)
@Injectable()
export class OpenFlowCommandHandler implements ICommandHandler<OpenFlowCommand> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly openIn: OpenInService,
  ) {}

  public async execute({
    props,
  }: OpenFlowCommand): Promise<OpenFlowResponseDto> {
    const file = await this.catalog.fileOf(props.id);
    if (file === null) {
      throw new FlowNotFoundException("no flow has this id", {
        metadata: { id: props.id },
      });
    }
    return this.openIn.openInEditor({ path: file });
  }
}
