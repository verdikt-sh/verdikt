import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListServerConversationsQuery } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.query";
import type { ListServerConversationsResponseDto } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.response.dto";
import { ArchivedConversationService } from "@repo/core/modules/archive/services/archived-conversation/archived-conversation.service";

@QueryHandler(ListServerConversationsQuery)
@Injectable()
export class ListServerConversationsQueryHandler implements IQueryHandler<ListServerConversationsQuery> {
  public constructor(
    private readonly conversations: ArchivedConversationService,
  ) {}

  public execute({
    props,
  }: ListServerConversationsQuery): Promise<ListServerConversationsResponseDto> {
    return this.conversations.onServer(props.taskId);
  }
}
