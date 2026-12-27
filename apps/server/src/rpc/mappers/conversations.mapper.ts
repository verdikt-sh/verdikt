import {
  CONVERSATION_CHUNK_CONTENT_TYPE,
  type ConversationChunkContent,
  type ConversationChunkInput,
  type ConversationChunkReadInput,
  type ConversationChunkStored,
  type ConversationCopies,
  type ConversationCopiesDeletion,
  type ConversationCopiesInput,
} from "@repo/server-contract/conversations.contract";

import type { Viewer } from "~/access/viewer";
import { AppendConversationChunkCommand } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command";
import type { AppendConversationChunkResponseDto } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.response.dto";
import { DeleteConversationCopiesCommand } from "~/conversations/commands/delete-conversation-copies/delete-conversation-copies.command";
import { ListOwnConversationCopiesQuery } from "~/conversations/queries/list-own-conversation-copies/list-own-conversation-copies.query";
import type { ListOwnConversationCopiesResponseDto } from "~/conversations/queries/list-own-conversation-copies/list-own-conversation-copies.response.dto";
import { ReadOwnConversationChunkQuery } from "~/conversations/queries/read-own-conversation-chunk/read-own-conversation-chunk.query";
import type { ReadOwnConversationChunkResponseDto } from "~/conversations/queries/read-own-conversation-chunk/read-own-conversation-chunk.response.dto";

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

export function toListOwnConversationCopiesQuery(
  input: ConversationCopiesInput,
  viewer: Viewer,
): ListOwnConversationCopiesQuery {
  return new ListOwnConversationCopiesQuery({
    memberId: viewer.memberId,
    sessionIds: input.sessions,
    cursor: input.cursor ?? null,
    limit: input.limit,
  });
}

export function toConversationCopies(
  listed: ListOwnConversationCopiesResponseDto,
): ConversationCopies {
  return {
    copies: listed.copies.map((copy) => ({
      id: copy.id,
      conversation: copy.conversationId,
      session: copy.sessionId,
      chunks: copy.chunks,
      bytes: copy.rawBytes,
      complete: copy.isComplete,
      updatedAt: copy.updatedAt.toISOString(),
    })),
    nextCursor: listed.nextCursor,
  };
}

export function toReadOwnConversationChunkQuery(
  input: ConversationChunkReadInput,
  viewer: Viewer,
): ReadOwnConversationChunkQuery {
  return new ReadOwnConversationChunkQuery({
    memberId: viewer.memberId,
    copyId: input.copy,
    seq: input.seq,
  });
}

export function toChunkContent(
  read: ReadOwnConversationChunkResponseDto,
): ConversationChunkContent {
  return {
    headers: {
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      "content-disposition": "attachment",
      "x-verdikt-chunk-hash": read.hash,
    },
    body: new File([Buffer.from(read.gzipped)], "chunk.gz", {
      type: CONVERSATION_CHUNK_CONTENT_TYPE,
    }),
  };
}
