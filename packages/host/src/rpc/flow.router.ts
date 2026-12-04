import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toCreatedFlow,
  toCreateFlowCommand,
  toEditFlowCommand,
  toFlowDetail,
  toFlowDetailRead,
  toFlowGroups,
  toFlowList,
  toFlowRun,
  toFlowRunRead,
  toGetFlowQuery,
  toGetFlowRunQuery,
  toListFlowGroupsQuery,
  toListFlowsQuery,
  toNextStepCommand,
} from "@repo/host/rpc/mappers/flow.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const flowRouter = {
  list: os.flow.list.handler(async ({ context, input }) =>
    toFlowList(await context.queryBus.execute(toListFlowsQuery(input))),
  ),
  run: os.flow.run.handler(async ({ context, input }) =>
    toFlowRunRead(await context.queryBus.execute(toGetFlowRunQuery(input))),
  ),
  next: os.flow.next.handler(async ({ context, input }) =>
    toFlowRun(await context.commandBus.execute(toNextStepCommand(input))),
  ),
  watchRuns: os.flow.watchRuns.handler(({ context, signal }) =>
    context.flows.watchRuns({ signal }),
  ),
  groups: os.flow.groups.handler(async ({ context }) =>
    toFlowGroups(await context.queryBus.execute(toListFlowGroupsQuery())),
  ),
  get: os.flow.get.handler(async ({ context, input }) =>
    toFlowDetailRead(await context.queryBus.execute(toGetFlowQuery(input))),
  ),
  create: os.flow.create.handler(async ({ context }) =>
    toCreatedFlow(await context.commandBus.execute(toCreateFlowCommand())),
  ),
  edit: os.flow.edit.handler(async ({ context, input }) =>
    toFlowDetail(await context.commandBus.execute(toEditFlowCommand(input))),
  ),
  watchCatalog: os.flow.watchCatalog.handler(({ context, signal }) =>
    context.flows.watchCatalog({ signal }),
  ),
};
