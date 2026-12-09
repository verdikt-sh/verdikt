import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toFrictionsStored,
  toReportFrictionsCommand,
} from "~/rpc/mappers/frictions.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.frictions)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const frictionsRouter = {
  report: os.report
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toFrictionsStored(
        await context.commandBus.execute(
          toReportFrictionsCommand(input, context.viewer),
        ),
      ),
    ),
};
