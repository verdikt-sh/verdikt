import type {
  ConversationChunkInput,
  ConversationChunkStored,
  ConversationCopiesDeletion,
} from "@repo/server-contract/conversations.contract";

import type { Viewer } from "~/access/viewer";
import { AppendConversationChunkCommand } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command";
import type { AppendConversationChunkResponseDto } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.response.dto";
import { DeleteConversationCopiesCommand } from "~/conversations/commands/delete-conversation-copies/delete-conversation-copies.command";

export async function toAppendConversationChunkCommand(
  input: ConversationChunkInput,
  viewer: Viewer,
): Promise<AppendConversationChunkCommand> {
  return new AppendConversationChunkCommand({
    memberId: viewer.memberId,
    copyId: input.query.copy,
    conversationId: input.query.conversation,
    sessionId: input.query.session,
    taskId: input.query.task,
    seq: input.query.seq,
    start: input.query.start,
    hash: input.query.hash,
    gzipped: new Uint8Array(await input.body.arrayBuffer()),
  });
}

export function toChunkStored(
  appended: AppendConversationChunkResponseDto,
): ConversationChunkStored {
  return { stored: appended.stored };
}

export function toDeleteConversationCopiesCommand(
  input: ConversationCopiesDeletion,
  viewer: Viewer,
): DeleteConversationCopiesCommand {
  return new DeleteConversationCopiesCommand({
    memberId: viewer.memberId,
    taskId: input.taskId,
  });
}
