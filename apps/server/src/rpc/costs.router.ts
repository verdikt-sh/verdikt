import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toAppendCostsCommand,
  toCostsAppended,
  toCostsForgotten,
  toForgetCostsCommand,
  toPullCostsQuery,
  toPulledCosts,
} from "~/rpc/mappers/costs.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.costs)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const costsRouter = {
  append: os.append
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toCostsAppended(
        await context.commandBus.execute(
          toAppendCostsCommand(input, context.viewer),
        ),
      ),
    ),
  forget: os.forget
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toCostsForgotten(
        await context.commandBus.execute(
          toForgetCostsCommand(input, context.viewer),
        ),
      ),
    ),
  pull: os.pull
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toPulledCosts(
        await context.queryBus.execute(toPullCostsQuery(input, context.viewer)),
      ),
    ),
};
