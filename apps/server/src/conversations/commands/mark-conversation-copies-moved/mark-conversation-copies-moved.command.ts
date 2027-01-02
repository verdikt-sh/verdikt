import { Command } from "@nestjs/cqrs";

import type { MarkConversationCopiesMovedResponseDto } from "~/conversations/commands/mark-conversation-copies-moved/mark-conversation-copies-moved.response.dto";

export interface MarkConversationCopiesMovedProps {
  memberId: string;
  copyIds: readonly string[];
  isMoved: boolean;
}

export class MarkConversationCopiesMovedCommand extends Command<MarkConversationCopiesMovedResponseDto> {
  public constructor(public readonly props: MarkConversationCopiesMovedProps) {
    super();
  }
}
