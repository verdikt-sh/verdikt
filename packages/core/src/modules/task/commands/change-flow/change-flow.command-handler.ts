import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ChangeFlowCommand } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import { TaskCreationService } from "@repo/core/modules/task/services/task-creation/task-creation.service";

@CommandHandler(ChangeFlowCommand)
@Injectable()
export class ChangeFlowCommandHandler implements ICommandHandler<ChangeFlowCommand> {
  public constructor(private readonly creation: TaskCreationService) {}

  public execute({ props }: ChangeFlowCommand): Promise<CreateTaskResponseDto> {
    return this.creation.changeFlow(props);
  }
}
