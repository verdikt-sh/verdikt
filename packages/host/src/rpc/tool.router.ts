import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetToolQuery,
  toListToolGroupsQuery,
  toRemoveToolCommand,
  toShowToolFileCommand,
  toToolDetailRead,
  toToolDone,
  toToolFileShown,
  toToolGroups,
} from "@repo/host/rpc/mappers/tool.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const toolRouter = {
  groups: os.tool.groups.handler(async ({ context }) =>
    toToolGroups(await context.queryBus.execute(toListToolGroupsQuery())),
  ),
  watchCatalog: os.tool.watchCatalog.handler(({ context, signal }) =>
    context.tools.watchCatalog({ signal }),
  ),
  get: os.tool.get.handler(async ({ context, input }) =>
    toToolDetailRead(await context.queryBus.execute(toGetToolQuery(input))),
  ),
  showFile: os.tool.showFile.handler(async ({ context, input }) =>
    toToolFileShown(
      await context.commandBus.execute(toShowToolFileCommand(input)),
    ),
  ),
  remove: os.tool.remove.handler(async ({ context, input }) =>
    toToolDone(await context.commandBus.execute(toRemoveToolCommand(input))),
  ),
};
