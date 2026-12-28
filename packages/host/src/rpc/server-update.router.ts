import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAcknowledgeServerUpdateCommand,
  toGetServerUpdateQuery,
  toServerUpdateDone,
  toServerUpdateRead,
  toStartServerUpdateCommand,
} from "@repo/host/rpc/mappers/server-update.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const serverUpdateRouter = {
  read: os.serverUpdate.read.handler(async ({ context, input }) =>
    toServerUpdateRead(
      await context.queryBus.execute(toGetServerUpdateQuery(input)),
    ),
  ),
  start: os.serverUpdate.start.handler(async ({ context, input }) =>
    toServerUpdateDone(
      await context.commandBus.execute(toStartServerUpdateCommand(input)),
    ),
  ),
  acknowledge: os.serverUpdate.acknowledge.handler(async ({ context, input }) =>
    toServerUpdateDone(
      await context.commandBus.execute(toAcknowledgeServerUpdateCommand(input)),
    ),
  ),
};
