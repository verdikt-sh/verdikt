import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import { READ_CONVERSATION_CHUNK_REFUSALS } from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  ConversationChunkContent,
  ConversationCopiesPage,
  ConversationCopiesWindow,
  ReadConversationChunkRefusal,
  ServerAnswer,
  ServerConversationCopiesPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const pageSchema = z.object({
  copies: z.array(
    z.object({
      id: z.uuid(),
      conversation: z.string(),
      session: z.string(),
      chunks: z.number().int().min(0),
      bytes: z.number().int().min(0),
      complete: z.boolean(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

const chunkSchema = z.object({
  headers: z.object({
    "x-verdikt-chunk-hash": z.string().regex(/^[0-9a-f]{64}$/u),
  }),
  body: z.instanceof(Blob),
});

export class HttpServerConversationCopiesClient implements ServerConversationCopiesPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async list(
    key: SessionKey,
    { sessionIds, cursor }: ConversationCopiesWindow,
  ): Promise<ServerAnswer<ConversationCopiesPage>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.conversations.listCopies(
          {
            sessions: [...sessionIds],
            ...(cursor === null ? {} : { cursor }),
          },
          options,
        ),
      schemaOf: () => pageSchema,
    });
    return answerOf(
      {
        procedure: "conversations.listCopies",
        outcome,
        refusals: [],
        toValue: ({ copies, nextCursor }) => ({
          nextCursor,
          copies: copies.map(({ conversation, session, ...copy }) => ({
            ...copy,
            conversationId: conversation,
            sessionId: session,
          })),
        }),
      },
      this.logger,
    );
  }

  public async readChunk(
    key: SessionKey,
    { copyId, seq }: { copyId: string; seq: number },
  ): Promise<
    ServerAnswer<ConversationChunkContent, ReadConversationChunkRefusal>
  > {
    const outcome = await this.http.call({
      key,
      send: async (client, options) => {
        const answer = chunkSchema.parse(
          await client.conversations.readChunk({ copy: copyId, seq }, options),
        );
        return {
          hash: answer.headers["x-verdikt-chunk-hash"],
          gzip: new Uint8Array(await answer.body.arrayBuffer()),
        };
      },
      schemaOf: () =>
        z.object({ hash: z.string(), gzip: z.instanceof(Uint8Array) }),
    });
    return answerOf(
      {
        procedure: "conversations.readChunk",
        outcome,
        refusals: READ_CONVERSATION_CHUNK_REFUSALS,
        toValue: (content) => content,
      },
      this.logger,
    );
  }
}
