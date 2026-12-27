import { Query } from "@nestjs/cqrs";

import type { ReadOwnConversationChunkResponseDto } from "~/conversations/queries/read-own-conversation-chunk/read-own-conversation-chunk.response.dto";

export interface ReadOwnConversationChunkProps {
  memberId: string;
  copyId: string;
  seq: number;
}

export class ReadOwnConversationChunkQuery extends Query<ReadOwnConversationChunkResponseDto> {
  public constructor(public readonly props: ReadOwnConversationChunkProps) {
    super();
  }
}
