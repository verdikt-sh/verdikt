import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ReadArchivedConversationQuery } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.query";
import type { ReadArchivedConversationResponseDto } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.response.dto";
import { ArchivedConversationService } from "@repo/core/modules/archive/services/archived-conversation/archived-conversation.service";

@QueryHandler(ReadArchivedConversationQuery)
@Injectable()
export class ReadArchivedConversationQueryHandler implements IQueryHandler<ReadArchivedConversationQuery> {
  public constructor(
    private readonly conversations: ArchivedConversationService,
  ) {}

  public execute({
    props,
  }: ReadArchivedConversationQuery): Promise<ReadArchivedConversationResponseDto | null> {
    return this.conversations.read(props.sessionId);
  }
}
