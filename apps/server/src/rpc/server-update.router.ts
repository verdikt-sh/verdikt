import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toGetServerUpdateQuery,
  toServerUpdate,
  toStartServerUpdateCommand,
} from "~/rpc/mappers/server-update.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.serverUpdate)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const serverUpdateRouter = {
  read: os.read.handler(async ({ context }) =>
    toServerUpdate(await context.queryBus.execute(toGetServerUpdateQuery())),
  ),
  start: os.start
    .use(signedInMiddleware)
    .handler(async ({ context, input }) => {
      await context.commandBus.execute(
        toStartServerUpdateCommand(input, context.viewer),
      );
      return {};
    }),
};
