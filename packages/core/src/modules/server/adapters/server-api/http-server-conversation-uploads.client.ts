import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  DELETE_CONVERSATION_COPIES_REFUSALS,
  PUT_CONVERSATION_CHUNK_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  ConversationChunkUpload,
  DeleteConversationCopiesRefusal,
  PutConversationChunkRefusal,
  ServerAnswer,
  ServerConversationUploadsPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const doneSchema = z
  .object({})
  .loose()
  .transform(() => null);

export class HttpServerConversationUploadsClient implements ServerConversationUploadsPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async putChunk(
    key: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const body = new File([Buffer.from(chunk.gzip)], "chunk.gz", {
      type: "application/gzip",
    });
    const outcome = await this.http.call(
      {
        key,
        send: (client, options) =>
          client.conversations.appendChunk(
            {
              query: {
                copy: chunk.copyId,
                conversation: chunk.conversationId,
                session: chunk.sessionId,
                task: chunk.taskId,
                seq: chunk.seq,
                start: chunk.start,
                hash: chunk.hash,
              },
              body,
            },
            options,
          ),
        schemaOf: () => doneSchema,
      },
      { sentBytes: chunk.gzip.byteLength },
    );
    return answerOf(
      {
        procedure: "conversations.appendChunk",
        outcome,
        refusals: PUT_CONVERSATION_CHUNK_REFUSALS,
        toValue: () => null,
      },
      this.logger,
    );
  }

  public async deleteCopies(
    key: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<null, DeleteConversationCopiesRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.conversations.deleteCopies({ taskId }, options),
      schemaOf: () => doneSchema,
    });
    return answerOf(
      {
        procedure: "conversations.deleteCopies",
        outcome,
        refusals: DELETE_CONVERSATION_COPIES_REFUSALS,
        toValue: () => null,
      },
      this.logger,
    );
  }
}
