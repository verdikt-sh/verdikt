import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { NewFlowCommand } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import type { NewFlowTaskResponseDto } from "@repo/core/modules/task/commands/new-flow/new-flow.response.dto";
import { TaskCreationService } from "@repo/core/modules/task/services/task-creation/task-creation.service";

@CommandHandler(NewFlowCommand)
@Injectable()
export class NewFlowCommandHandler implements ICommandHandler<NewFlowCommand> {
  public constructor(private readonly creation: TaskCreationService) {}

  public execute({ props }: NewFlowCommand): Promise<NewFlowTaskResponseDto> {
    return this.creation.newFlow(props);
  }
}
