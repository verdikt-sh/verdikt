import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListConversationsHereQuery } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.query";
import type { ListConversationsHereResponseDto } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.response.dto";
import { ArchivedConversationService } from "@repo/core/modules/archive/services/archived-conversation/archived-conversation.service";

@QueryHandler(ListConversationsHereQuery)
@Injectable()
export class ListConversationsHereQueryHandler implements IQueryHandler<ListConversationsHereQuery> {
  public constructor(
    private readonly conversations: ArchivedConversationService,
  ) {}

  public execute(
    _query: ListConversationsHereQuery,
  ): Promise<ListConversationsHereResponseDto> {
    return this.conversations.here();
  }
}
