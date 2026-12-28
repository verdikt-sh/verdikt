import { Inject, Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import {
  CONVERSATION_COPY_REPOSITORY,
  type ConversationFigures,
  type ConversationFilters,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";

export type { ConversationFigures } from "~/conversations/database/conversation-copy.repository.port";

@Injectable()
export class ConversationsService {
  public constructor(
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: ConversationCopyRepositoryPort,
    private readonly accounts: AccountsService,
  ) {}

  public figures(
    filters: Omit<ConversationFilters, "organizationId">,
  ): Promise<ConversationFigures[]> {
    return this.copies.figures({
      ...filters,
      organizationId: this.accounts.organizationId(),
    });
  }
}
