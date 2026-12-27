import { Command } from "@nestjs/cqrs";
import type { ConversationDownload } from "@repo/core/modules/conversation-download/conversation-download.service";

export interface DownloadConversationProps {
  taskId: string;
  sessionId: string;
}

export class DownloadConversationCommand extends Command<ConversationDownload> {
  public constructor(public readonly props: DownloadConversationProps) {
    super();
  }
}
