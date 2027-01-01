import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  LIST_SIDE_FILES_REFUSALS,
  PUT_CONVERSATION_CHUNK_REFUSALS,
  READ_CONVERSATION_CHUNK_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  ConversationChunkContent,
  ConversationCopiesPage,
  ConversationCopiesWindow,
  MovedCopies,
  PutConversationChunkRefusal,
  ReadConversationChunkRefusal,
  ServerAnswer,
  ServerConversationCopiesPort,
  ServerSideFilesPage,
  SessionKey,
  SideFileChunkUpload,
  SideFilesWindow,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { isSideFilePath } from "@repo/server-contract/conversations.contract";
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

const hashSchema = z.string().regex(/^[0-9a-f]{64}$/u);

const sidesSchema = z.object({
  files: z.array(
    z.object({
      id: z.uuid(),
      path: z.string().refine(isSideFilePath),
      chunks: z.number().int().min(0),
      bytes: z.number().int().min(0),
      hash: hashSchema,
      complete: z.boolean(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

const movedSchema = z.object({ copyIds: z.array(z.uuid()) });

const chunkSchema = z.object({
  headers: z.object({
    "x-verdikt-chunk-hash": hashSchema,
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

  public async appendSide(
    key: SessionKey,
    { copyId, fileId, wholeHash, gzip, ...chunk }: SideFileChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.conversations.appendSideChunk(
          {
            query: {
              ...chunk,
              copy: copyId,
              file: fileId,
              ...(wholeHash === null ? {} : { whole: wholeHash }),
            },
            body: new File([Buffer.from(gzip)], "chunk.gz", {
              type: "application/gzip",
            }),
          },
          options,
        ),
      schemaOf: () => z.object({}),
    });
    return answerOf(
      {
        procedure: "conversations.appendSideChunk",
        outcome,
        refusals: PUT_CONVERSATION_CHUNK_REFUSALS,
        toValue: () => null,
      },
      this.logger,
    );
  }

  public async listSides(
    key: SessionKey,
    { copyId, cursor }: SideFilesWindow,
  ): Promise<ServerAnswer<ServerSideFilesPage, "copy-gone">> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.conversations.listSideFiles(
          { copy: copyId, ...(cursor === null ? {} : { cursor }) },
          options,
        ),
      schemaOf: () => sidesSchema,
    });
    return answerOf(
      {
        procedure: "conversations.listSideFiles",
        outcome,
        refusals: LIST_SIDE_FILES_REFUSALS,
        toValue: (page) => page,
      },
      this.logger,
    );
  }

  public async markMoved(
    key: SessionKey,
    { copyIds, isMoved }: MovedCopies,
  ): Promise<ServerAnswer<string[]>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.conversations.markMoved(
          { copyIds: [...copyIds], isMoved },
          options,
        ),
      schemaOf: () => movedSchema,
    });
    return answerOf(
      {
        procedure: "conversations.markMoved",
        outcome,
        refusals: [],
        toValue: (marked) => marked.copyIds,
      },
      this.logger,
    );
  }
}
