import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAddDocumentCommand,
  toCheckedPaths,
  toCheckPathsQuery,
  toDeleteDocumentCommand,
  toDismissDocumentOfferCommand,
  toDocumentDone,
  toDocumentList,
  toFileRead,
  toListDocumentsQuery,
  toListWorktreeFilesQuery,
  toReadDocumentQuery,
  toReadWorktreeFileQuery,
  toRemoveAddedDocumentCommand,
  toWorktreeFileList,
} from "@repo/host/rpc/mappers/document.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const documentRouter = {
  list: os.document.list.handler(async ({ context, input }) =>
    toDocumentList(await context.queryBus.execute(toListDocumentsQuery(input))),
  ),
  watchList: os.document.watchList.handler(({ context, input, signal }) =>
    context.documents.watchList(input, { signal }),
  ),
  read: os.document.read.handler(async ({ context, input }) =>
    toFileRead(await context.queryBus.execute(toReadDocumentQuery(input))),
  ),
  readFile: os.document.readFile.handler(async ({ context, input }) =>
    toFileRead(await context.queryBus.execute(toReadWorktreeFileQuery(input))),
  ),
  checkPaths: os.document.checkPaths.handler(async ({ context, input }) =>
    toCheckedPaths(await context.queryBus.execute(toCheckPathsQuery(input))),
  ),
  listFiles: os.document.listFiles.handler(async ({ context, input }) =>
    toWorktreeFileList(
      await context.queryBus.execute(toListWorktreeFilesQuery(input)),
    ),
  ),
  watchFiles: os.document.watchFiles.handler(({ context, input, signal }) =>
    context.documents.watchFiles(input, { signal }),
  ),
  add: os.document.add.handler(async ({ context, input }) =>
    toDocumentDone(
      await context.commandBus.execute(toAddDocumentCommand(input)),
    ),
  ),
  removeAdded: os.document.removeAdded.handler(async ({ context, input }) =>
    toDocumentDone(
      await context.commandBus.execute(toRemoveAddedDocumentCommand(input)),
    ),
  ),
  dismissOffer: os.document.dismissOffer.handler(async ({ context, input }) =>
    toDocumentDone(
      await context.commandBus.execute(toDismissDocumentOfferCommand(input)),
    ),
  ),
  delete: os.document.delete.handler(async ({ context, input }) =>
    toDocumentDone(
      await context.commandBus.execute(toDeleteDocumentCommand(input)),
    ),
  ),
};
