import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import { NewFlowCommand } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import { TaskConversationService } from "@repo/core/modules/task/services/task-conversation/task-conversation.service";

@CommandHandler(NewFlowCommand)
@Injectable()
export class NewFlowCommandHandler implements ICommandHandler<NewFlowCommand> {
  public constructor(private readonly conversations: TaskConversationService) {}

  public execute({
    props,
  }: NewFlowCommand): Promise<FlowConversationTaskResponseDto> {
    return this.conversations.newFlow(props);
  }
}
