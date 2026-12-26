import type {
  HttpOutcome,
  HttpSessionKey,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

export interface HttpConversationChunk {
  copyId: string;
  conversationId: string;
  sessionId: string;
  taskId: string;
  seq: number;
  start: number;
  hash: string;
  gzip: Uint8Array;
}

const doneSchema = z
  .object({})
  .loose()
  .transform(() => null);

export class HttpServerConversationsClient {
  public constructor(private readonly http: ServerHttpClient) {}

  public append(
    key: HttpSessionKey,
    chunk: HttpConversationChunk,
  ): Promise<HttpOutcome<null>> {
    const body = new File([Buffer.from(chunk.gzip)], "chunk.gz", {
      type: "application/gzip",
    });
    return this.http.call({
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
    });
  }

  public deleteCopies(
    key: HttpSessionKey,
    taskId: string,
  ): Promise<HttpOutcome<null>> {
    return this.http.call({
      key,
      send: (client, options) =>
        client.conversations.deleteCopies({ taskId }, options),
      schemaOf: () => doneSchema,
    });
  }
}
