import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DownloadConversationCommand } from "@repo/core/modules/archive/commands/download-conversation/download-conversation.command";
import { ArchivedConversationService } from "@repo/core/modules/archive/services/archived-conversation/archived-conversation.service";
import type { ConversationDownload } from "@repo/core/modules/conversation-download/conversation-download.service";

@CommandHandler(DownloadConversationCommand)
@Injectable()
export class DownloadConversationCommandHandler implements ICommandHandler<DownloadConversationCommand> {
  public constructor(
    private readonly conversations: ArchivedConversationService,
  ) {}

  public execute({
    props,
  }: DownloadConversationCommand): Promise<ConversationDownload> {
    return this.conversations.download(props);
  }
}
