import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toGetSendCoverageQuery,
  toGetSendRulesQuery,
  toReportSendingCommand,
  toSendingCoverage,
  toSendingRules,
  toSendRuleSet,
  toSetSendRuleCommand,
} from "~/rpc/mappers/sending.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.sending)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const sendingRouter = {
  rules: os.rules.handler(async ({ context }) =>
    toSendingRules(await context.queryBus.execute(toGetSendRulesQuery())),
  ),
  setRule: os.setRule
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toSendRuleSet(
        await context.commandBus.execute(
          toSetSendRuleCommand(input, context.viewer),
        ),
      ),
    ),
  report: os.report
    .use(signedInMiddleware)
    .handler(async ({ context, input }) => {
      await context.commandBus.execute(
        toReportSendingCommand(input, context.viewer),
      );
      return {};
    }),
  coverage: os.coverage.handler(async ({ context }) =>
    toSendingCoverage(await context.queryBus.execute(toGetSendCoverageQuery())),
  ),
};
