import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";

import { DeleteConversationCopiesCommand } from "~/conversations/commands/delete-conversation-copies/delete-conversation-copies.command";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";

@CommandHandler(DeleteConversationCopiesCommand)
@Injectable()
export class DeleteConversationCopiesCommandHandler implements ICommandHandler<DeleteConversationCopiesCommand> {
  public constructor(private readonly pruning: ConversationPruningService) {}

  public execute({ props }: DeleteConversationCopiesCommand): Promise<void> {
    return this.pruning.deleteCopiesOfTask(props);
  }
}
