import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toListOpenInQuery,
  toOpenFileCommand,
  toOpenFileResult,
  toOpenInDone,
  toOpenInList,
  toOpenInOpened,
  toOpenTaskCommand,
  toSaveOpenInCommand,
} from "@repo/host/rpc/mappers/open-in.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const openInRouter = {
  list: os.openIn.list.handler(async ({ context }) =>
    toOpenInList(await context.queryBus.execute(toListOpenInQuery())),
  ),
  save: os.openIn.save.handler(async ({ context, input }) =>
    toOpenInDone(await context.commandBus.execute(toSaveOpenInCommand(input))),
  ),
  openTask: os.openIn.openTask.handler(async ({ context, input }) =>
    toOpenInOpened(await context.commandBus.execute(toOpenTaskCommand(input))),
  ),
  openFile: os.openIn.openFile.handler(async ({ context, input }) =>
    toOpenFileResult(
      await context.commandBus.execute(toOpenFileCommand(input)),
    ),
  ),
};
