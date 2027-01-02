import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toAppendConversationChunkCommand,
  toAppendSideFileChunkCommand,
  toChunkContent,
  toChunkStored,
  toConversationCopies,
  toConversationSideFiles,
  toCopiesMoved,
  toDeleteConversationCopiesCommand,
  toListOwnConversationCopiesQuery,
  toListOwnSideFilesQuery,
  toMarkConversationCopiesMovedCommand,
  toReadOwnConversationChunkQuery,
} from "~/rpc/mappers/conversations.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.conversations)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const conversationsRouter = {
  appendChunk: os.appendChunk
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toChunkStored(
        await context.commandBus.execute(
          await toAppendConversationChunkCommand(input, context.viewer),
        ),
      ),
    ),
  appendSideChunk: os.appendSideChunk
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toChunkStored(
        await context.commandBus.execute(
          await toAppendSideFileChunkCommand(input, context.viewer),
        ),
      ),
    ),
  listSideFiles: os.listSideFiles
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toConversationSideFiles(
        await context.queryBus.execute(
          toListOwnSideFilesQuery(input, context.viewer),
        ),
      ),
    ),
  deleteCopies: os.deleteCopies
    .use(signedInMiddleware)
    .handler(async ({ context, input }) => {
      await context.commandBus.execute(
        toDeleteConversationCopiesCommand(input, context.viewer),
      );
      return {};
    }),
  markMoved: os.markMoved
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toCopiesMoved(
        await context.commandBus.execute(
          toMarkConversationCopiesMovedCommand(input, context.viewer),
        ),
      ),
    ),
  listCopies: os.listCopies
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toConversationCopies(
        await context.queryBus.execute(
          toListOwnConversationCopiesQuery(input, context.viewer),
        ),
      ),
    ),
  readChunk: os.readChunk
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toChunkContent(
        await context.queryBus.execute(
          toReadOwnConversationChunkQuery(input, context.viewer),
        ),
      ),
    ),
};
