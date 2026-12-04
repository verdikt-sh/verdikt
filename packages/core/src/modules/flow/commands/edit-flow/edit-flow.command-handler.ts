import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { EditFlowCommand } from "@repo/core/modules/flow/commands/edit-flow/edit-flow.command";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";

@CommandHandler(EditFlowCommand)
@Injectable()
export class EditFlowCommandHandler implements ICommandHandler<EditFlowCommand> {
  public constructor(private readonly catalog: FlowCatalogService) {}

  public execute(command: EditFlowCommand): Promise<FlowDetailResponseDto> {
    return this.catalog.edit(command.props.id, command.props.edit);
  }
}
