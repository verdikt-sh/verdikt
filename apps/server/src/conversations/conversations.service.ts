import { Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import {
  ConversationCopyRepository,
  type ConversationFigures,
  type ConversationFilters,
} from "~/conversations/database/conversation-copy.repository";

export type { ConversationFigures } from "~/conversations/database/conversation-copy.repository";

@Injectable()
export class ConversationsService {
  public constructor(
    private readonly copies: ConversationCopyRepository,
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
