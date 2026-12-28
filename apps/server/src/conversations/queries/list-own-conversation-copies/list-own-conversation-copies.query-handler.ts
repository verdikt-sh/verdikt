import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import {
  CONVERSATION_COPY_REPOSITORY,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import { ListOwnConversationCopiesQuery } from "~/conversations/queries/list-own-conversation-copies/list-own-conversation-copies.query";
import type { ListOwnConversationCopiesResponseDto } from "~/conversations/queries/list-own-conversation-copies/list-own-conversation-copies.response.dto";

@QueryHandler(ListOwnConversationCopiesQuery)
@Injectable()
export class ListOwnConversationCopiesQueryHandler implements IQueryHandler<ListOwnConversationCopiesQuery> {
  public constructor(
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: ConversationCopyRepositoryPort,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props: { memberId, sessionIds, cursor, limit },
  }: ListOwnConversationCopiesQuery): Promise<ListOwnConversationCopiesResponseDto> {
    const found = await this.copies.listOwn({
      organizationId: this.accounts.organizationId(),
      owner: memberId,
      sessionIds,
      before: cursor,
      limit: limit + 1,
    });
    const copies = found.slice(0, limit);
    return {
      copies,
      nextCursor: found.length > limit ? (copies.at(-1)?.id ?? null) : null,
    };
  }
}
