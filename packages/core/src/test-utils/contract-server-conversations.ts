import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  refusedOr,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import {
  CONVERSATION_CHUNK_CONTENT_TYPE,
  conversationsContract,
} from "@repo/server-contract/conversations.contract";

export function conversationsRouterOf(
  api: ServerApiPort,
): Router<typeof conversationsContract, StubContext> {
  const os = implement(conversationsContract).$context<StubContext>();
  return {
    appendChunk: os.appendChunk.handler(async ({ context, input, errors }) => {
      const { query, body } = input;
      refusedOr(
        await api.conversationUploads.putChunk(keyOf(context), {
          copyId: query.copy,
          conversationId: query.conversation,
          sessionId: query.session,
          taskId: query.task,
          seq: query.seq,
          start: query.start,
          hash: query.hash,
          gzip: new Uint8Array(await body.arrayBuffer()),
        }),
        {
          "hash-mismatch": errors["CONVERSATIONS.HASH_MISMATCH"],
          "too-large": errors["CONVERSATIONS.TOO_LARGE"],
          conflict: errors["CONVERSATIONS.CONFLICT"],
          "store-full": errors["CONVERSATIONS.STORE_FULL"],
        },
      );
      return { stored: true };
    }),
    appendSideChunk: os.appendSideChunk.handler(
      async ({ context, input, errors }) => {
        const { copy, file, whole, ...chunk } = input.query;
        refusedOr(
          await api.conversationCopies.appendSide(keyOf(context), {
            ...chunk,
            copyId: copy,
            fileId: file,
            wholeHash: whole ?? null,
            gzip: new Uint8Array(await input.body.arrayBuffer()),
          }),
          {
            "hash-mismatch": errors["CONVERSATIONS.HASH_MISMATCH"],
            "too-large": errors["CONVERSATIONS.TOO_LARGE"],
            conflict: errors["CONVERSATIONS.CONFLICT"],
            "store-full": errors["CONVERSATIONS.STORE_FULL"],
          },
        );
        return { stored: true };
      },
    ),
    listSideFiles: os.listSideFiles.handler(
      async ({ context, input, errors }) => {
        const { files, nextCursor } = refusedOr(
          await api.conversationCopies.listSides(keyOf(context), {
            copyId: input.copy,
            cursor: input.cursor ?? null,
          }),
          { "copy-gone": errors["CONVERSATIONS.NOT_FOUND"] },
        );
        return { nextCursor, files: [...files] };
      },
    ),
    deleteCopies: os.deleteCopies.handler(async ({ context, input }) => {
      valueOf(
        await api.conversationUploads.deleteCopies(
          keyOf(context),
          input.taskId,
        ),
      );
      return {};
    }),
    listCopies: os.listCopies.handler(async ({ context, input }) => {
      const { copies, nextCursor } = valueOf(
        await api.conversationCopies.list(keyOf(context), {
          sessionIds: input.sessions,
          cursor: input.cursor ?? null,
        }),
      );
      return {
        nextCursor,
        copies: copies.map(({ conversationId, sessionId, ...copy }) => ({
          ...copy,
          conversation: conversationId,
          session: sessionId,
        })),
      };
    }),
    markMoved: os.markMoved.handler(async ({ context, input }) => ({
      copyIds: valueOf(
        await api.conversationCopies.markMoved(keyOf(context), input),
      ),
    })),
    readChunk: os.readChunk.handler(async ({ context, input, errors }) => {
      const { hash, gzip } = refusedOr(
        await api.conversationCopies.readChunk(keyOf(context), {
          copyId: input.copy,
          seq: input.seq,
        }),
        {
          "copy-gone": errors["CONVERSATIONS.NOT_FOUND"],
          "chunk-gone": errors["CONVERSATIONS.CHUNK_GONE"],
        },
      );
      return {
        headers: {
          "x-content-type-options": "nosniff" as const,
          "cache-control": "no-store" as const,
          "content-disposition": "attachment",
          "x-verdikt-chunk-hash": hash,
        },
        body: new File([Buffer.from(gzip)], "chunk.gz", {
          type: CONVERSATION_CHUNK_CONTENT_TYPE,
        }),
      };
    }),
  };
}
