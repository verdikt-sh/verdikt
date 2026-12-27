import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ChangeFlowCommand } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import type { FlowConversationTaskResponseDto } from "@repo/core/modules/task/commands/change-flow/change-flow.response.dto";
import { TaskConversationService } from "@repo/core/modules/task/services/task-conversation/task-conversation.service";

@CommandHandler(ChangeFlowCommand)
@Injectable()
export class ChangeFlowCommandHandler implements ICommandHandler<ChangeFlowCommand> {
  public constructor(private readonly conversations: TaskConversationService) {}

  public execute({
    props,
  }: ChangeFlowCommand): Promise<FlowConversationTaskResponseDto> {
    return this.conversations.changeFlow(props);
  }
}
