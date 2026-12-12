import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toLoadHoursStored,
  toShareLoadCommand,
  toStoreLoadHoursCommand,
} from "~/rpc/mappers/load.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.load)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const loadRouter = {
  putHours: os.putHours
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toLoadHoursStored(
        await context.commandBus.execute(
          toStoreLoadHoursCommand(input, context.viewer),
        ),
      ),
    ),
  share: os.share
    .use(signedInMiddleware)
    .handler(async ({ context, input }) => {
      await context.commandBus.execute(
        toShareLoadCommand(input, context.viewer),
      );
      return {};
    }),
};
