import { Query } from "@nestjs/cqrs";
import type { ListServerConversationsResponseDto } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.response.dto";

export interface ListServerConversationsProps {
  taskId: string;
}

export class ListServerConversationsQuery extends Query<ListServerConversationsResponseDto> {
  public constructor(public readonly props: ListServerConversationsProps) {
    super();
  }
}
