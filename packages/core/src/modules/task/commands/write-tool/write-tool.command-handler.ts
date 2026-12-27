import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import { WriteToolCommand } from "@repo/core/modules/task/commands/write-tool/write-tool.command";
import { TaskConversationService } from "@repo/core/modules/task/services/task-conversation/task-conversation.service";

@CommandHandler(WriteToolCommand)
@Injectable()
export class WriteToolCommandHandler implements ICommandHandler<WriteToolCommand> {
  public constructor(private readonly conversations: TaskConversationService) {}

  public execute({ props }: WriteToolCommand): Promise<CreateTaskResponseDto> {
    return this.conversations.writeTool(props);
  }
}
