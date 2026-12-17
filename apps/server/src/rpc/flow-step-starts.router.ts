import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toAppendFlowStepStartsCommand,
  toFlowStepStartsStored,
} from "~/rpc/mappers/flow-step-starts.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.flowStepStarts)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const flowStepStartsRouter = {
  append: os.append
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toFlowStepStartsStored(
        await context.commandBus.execute(
          toAppendFlowStepStartsCommand(input, context.viewer),
        ),
      ),
    ),
};
