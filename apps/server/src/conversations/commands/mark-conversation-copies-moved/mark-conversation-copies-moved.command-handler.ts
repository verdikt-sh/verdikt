import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { MarkConversationCopiesMovedCommand } from "~/conversations/commands/mark-conversation-copies-moved/mark-conversation-copies-moved.command";
import type { MarkConversationCopiesMovedResponseDto } from "~/conversations/commands/mark-conversation-copies-moved/mark-conversation-copies-moved.response.dto";
import {
  CONVERSATION_COPY_REPOSITORY,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";

@CommandHandler(MarkConversationCopiesMovedCommand)
@Injectable()
export class MarkConversationCopiesMovedCommandHandler implements ICommandHandler<MarkConversationCopiesMovedCommand> {
  public constructor(
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: Pick<ConversationCopyRepositoryPort, "markMoved">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props: { memberId, copyIds, isMoved },
  }: MarkConversationCopiesMovedCommand): Promise<MarkConversationCopiesMovedResponseDto> {
    const marked = await this.copies.markMoved({
      organizationId: this.accounts.organizationId(),
      owner: memberId,
      copyIds,
      movedAt: isMoved ? this.clock.now() : null,
    });
    return { copyIds: marked };
  }
}
