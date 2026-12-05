import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toFlowDetailRead,
  toFlowGroups,
  toFlowList,
  toFlowOpened,
  toFlowRun,
  toFlowRunRead,
  toGetFlowQuery,
  toGetFlowRunQuery,
  toListFlowGroupsQuery,
  toListFlowsQuery,
  toNextStepCommand,
  toOpenFlowCommand,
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
  open: os.flow.open.handler(async ({ context, input }) =>
    toFlowOpened(await context.commandBus.execute(toOpenFlowCommand(input))),
  ),
  watchCatalog: os.flow.watchCatalog.handler(({ context, signal }) =>
    context.flows.watchCatalog({ signal }),
  ),
};
