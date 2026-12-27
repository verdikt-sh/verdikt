import { Query } from "@nestjs/cqrs";

import type { ListOwnConversationCopiesResponseDto } from "~/conversations/queries/list-own-conversation-copies/list-own-conversation-copies.response.dto";

export interface ListOwnConversationCopiesProps {
  memberId: string;
  sessionIds: readonly string[];
  cursor: string | null;
  limit: number;
}

export class ListOwnConversationCopiesQuery extends Query<ListOwnConversationCopiesResponseDto> {
  public constructor(public readonly props: ListOwnConversationCopiesProps) {
    super();
  }
}
