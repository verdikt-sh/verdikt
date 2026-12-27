import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toArchivedDocumentBytes,
  toArchivedDocumentRead,
  toArchivedDocuments,
  toArchivedTaskView,
  toConversationRead,
  toGetArchivedTaskQuery,
  toReadArchivedConversationQuery,
  toListArchivedDocumentsQuery,
  toReadArchivedDocumentBytesQuery,
  toReadArchivedDocumentQuery,
} from "@repo/host/rpc/mappers/archive.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const archiveRouter = {
  task: os.archive.task.handler(async ({ context, input }) =>
    toArchivedTaskView(
      await context.queryBus.execute(toGetArchivedTaskQuery(input)),
    ),
  ),
  documents: os.archive.documents.handler(async ({ context, input }) =>
    toArchivedDocuments(
      await context.queryBus.execute(toListArchivedDocumentsQuery(input)),
    ),
  ),
  readDocument: os.archive.readDocument.handler(async ({ context, input }) =>
    toArchivedDocumentRead(
      await context.queryBus.execute(toReadArchivedDocumentQuery(input)),
    ),
  ),
  readDocumentBytes: os.archive.readDocumentBytes.handler(
    async ({ context, input }) =>
      toArchivedDocumentBytes(
        await context.queryBus.execute(toReadArchivedDocumentBytesQuery(input)),
      ),
  ),
  conversation: os.archive.conversation.handler(async ({ context, input }) =>
    toConversationRead(
      await context.queryBus.execute(toReadArchivedConversationQuery(input)),
    ),
  ),
};
