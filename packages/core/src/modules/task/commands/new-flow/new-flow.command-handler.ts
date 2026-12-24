import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import { NewFlowCommand } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import { TaskCreationService } from "@repo/core/modules/task/services/task-creation/task-creation.service";

@CommandHandler(NewFlowCommand)
@Injectable()
export class NewFlowCommandHandler implements ICommandHandler<NewFlowCommand> {
  public constructor(private readonly creation: TaskCreationService) {}

  public execute({
    props,
  }: NewFlowCommand): Promise<FlowConversationTaskResponseDto> {
    return this.creation.newFlow(props);
  }
}
