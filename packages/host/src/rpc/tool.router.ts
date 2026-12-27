import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetToolQuery,
  toLastToolCalls,
  toListLastToolCallsQuery,
  toListToolCallsQuery,
  toListToolFilesQuery,
  toToolFiles,
  toListToolGroupsQuery,
  toRemoveToolCommand,
  toRunToolCommand,
  toShowToolFileCommand,
  toStopToolCallCommand,
  toToolCalls,
  toToolRunAnswer,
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
  files: os.tool.files.handler(async ({ context, input }) =>
    toToolFiles(await context.queryBus.execute(toListToolFilesQuery(input))),
  ),
  run: os.tool.run.handler(async ({ context, input }) =>
    toToolRunAnswer(await context.commandBus.execute(toRunToolCommand(input))),
  ),
  watchCall: os.tool.watchCall.handler(({ context, input, signal }) =>
    context.tools.watchCall(input, { signal }),
  ),
  stop: os.tool.stop.handler(async ({ context, input }) =>
    toToolDone(await context.commandBus.execute(toStopToolCallCommand(input))),
  ),
  calls: os.tool.calls.handler(async ({ context, input }) =>
    toToolCalls(await context.queryBus.execute(toListToolCallsQuery(input))),
  ),
  lastCalls: os.tool.lastCalls.handler(async ({ context }) =>
    toLastToolCalls(await context.queryBus.execute(toListLastToolCallsQuery())),
  ),
  watchCalls: os.tool.watchCalls.handler(({ context, signal }) =>
    context.tools.watchCalls({ signal }),
  ),
};
