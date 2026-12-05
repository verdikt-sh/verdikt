import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toKeepTaskPanelCommand,
  toListTaskPanelsQuery,
  toTaskPanelDone,
  toTaskPanels,
} from "@repo/host/rpc/mappers/task-panel.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const taskPanelRouter = {
  list: os.taskPanel.list.handler(async ({ context }) =>
    toTaskPanels(await context.queryBus.execute(toListTaskPanelsQuery())),
  ),
  keep: os.taskPanel.keep.handler(async ({ context, input }) =>
    toTaskPanelDone(
      await context.commandBus.execute(toKeepTaskPanelCommand(input)),
    ),
  ),
};
