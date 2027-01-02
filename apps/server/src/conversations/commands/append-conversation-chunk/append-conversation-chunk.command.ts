import { Command } from "@nestjs/cqrs";

import type { AppendConversationChunkResponseDto } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.response.dto";

interface ConversationNames {
  conversationId: string;
  sessionId: string;
  taskId: string;
}

interface SideFileChunk {
  sideOf: string;
  path: string;
  wholeHash: string | null;
}

export interface AppendConversationChunkProps {
  memberId: string;
  copyId: string;
  of: ConversationNames | SideFileChunk;
  seq: number;
  start: number;
  hash: string;
  gzipped: Uint8Array;
}

export class AppendConversationChunkCommand extends Command<AppendConversationChunkResponseDto> {
  public constructor(public readonly props: AppendConversationChunkProps) {
    super();
  }
}
