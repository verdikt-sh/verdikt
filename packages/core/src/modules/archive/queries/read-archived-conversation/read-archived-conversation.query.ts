import { Query } from "@nestjs/cqrs";
import type { ReadArchivedConversationResponseDto } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.response.dto";

export interface ReadArchivedConversationProps {
  sessionId: string;
}

export class ReadArchivedConversationQuery extends Query<ReadArchivedConversationResponseDto | null> {
  public constructor(public readonly props: ReadArchivedConversationProps) {
    super();
  }
}
