import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CreateFlowCommand } from "@repo/core/modules/flow/commands/create-flow/create-flow.command";
import type { CreateFlowResponseDto } from "@repo/core/modules/flow/commands/create-flow/create-flow.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";

@CommandHandler(CreateFlowCommand)
@Injectable()
export class CreateFlowCommandHandler implements ICommandHandler<CreateFlowCommand> {
  public constructor(private readonly catalog: FlowCatalogService) {}

  public async execute(): Promise<CreateFlowResponseDto> {
    return { id: await this.catalog.create() };
  }
}
