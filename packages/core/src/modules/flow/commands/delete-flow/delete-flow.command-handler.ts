import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import type { DeleteFlowResponseDto } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.response.dto";
import { FlowDeletionService } from "@repo/core/modules/flow/services/flow-deletion/flow-deletion.service";

@CommandHandler(DeleteFlowCommand)
@Injectable()
export class DeleteFlowCommandHandler implements ICommandHandler<DeleteFlowCommand> {
  public constructor(private readonly deletions: FlowDeletionService) {}

  public execute({ props }: DeleteFlowCommand): Promise<DeleteFlowResponseDto> {
    return this.deletions.delete(props);
  }
}
