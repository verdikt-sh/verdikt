import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toCheckedPaths,
  toCheckPathsQuery,
  toDeleteDocumentCommand,
  toDocumentBytes,
  toDocumentDone,
  toDocumentList,
  toDocumentSharing,
  toDocumentSharingQuery,
  toFileRead,
  toListDocumentsQuery,
  toListWorktreeFilesQuery,
  toReadDocumentBytesQuery,
  toReadDocumentQuery,
  toReadWorktreeFileQuery,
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
  delete: os.document.delete.handler(async ({ context, input }) =>
    toDocumentDone(
      await context.commandBus.execute(toDeleteDocumentCommand(input)),
    ),
  ),
  readBytes: os.document.readBytes.handler(async ({ context, input }) =>
    toDocumentBytes(
      await context.queryBus.execute(toReadDocumentBytesQuery(input)),
    ),
  ),
  sharing: os.document.sharing.handler(async ({ context, input }) =>
    toDocumentSharing(
      await context.queryBus.execute(toDocumentSharingQuery(input)),
    ),
  ),
};
