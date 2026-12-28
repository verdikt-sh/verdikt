import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toCostChoices,
  toCostReport,
  toGetCostReportQuery,
  toGetTaskCostQuery,
  toListCostChoicesQuery,
  toTaskCost,
} from "@repo/host/rpc/mappers/cost.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const costRouter = {
  report: os.cost.report.handler(async ({ context, input }) =>
    toCostReport(await context.queryBus.execute(toGetCostReportQuery(input))),
  ),
  choices: os.cost.choices.handler(async ({ context, input }) =>
    toCostChoices(
      await context.queryBus.execute(toListCostChoicesQuery(input)),
    ),
  ),
  ofTask: os.cost.ofTask.handler(async ({ context, input }) =>
    toTaskCost(await context.queryBus.execute(toGetTaskCostQuery(input))),
  ),
  watchChanges: os.cost.watchChanges.handler(({ context, signal }) =>
    context.costs.watchChanges({ signal }),
  ),
};
