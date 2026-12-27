import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toDismissFoundLabelCommand,
  toHiddenLabel,
  toHideLabelCommand,
  toLabelDone,
  toLabelledTasks,
  toListTaskLabelsQuery,
  toListUsedLabelsQuery,
  toRenamedLabel,
  toRenameLabelCommand,
  toSetLabelsCommand,
  toUndoLabelNamesCommand,
  toUsedLabels,
} from "@repo/host/rpc/mappers/label.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const labelRouter = {
  tasks: os.label.tasks.handler(async ({ context, input }) =>
    toLabelledTasks(
      await context.queryBus.execute(toListTaskLabelsQuery(input)),
    ),
  ),
  used: os.label.used.handler(async ({ context, input }) =>
    toUsedLabels(await context.queryBus.execute(toListUsedLabelsQuery(input))),
  ),
  set: os.label.set.handler(async ({ context, input }) =>
    toLabelDone(
      await context.commandBus.execute(
        toSetLabelsCommand(input, context.actor),
      ),
    ),
  ),
  dismissFound: os.label.dismissFound.handler(async ({ context, input }) =>
    toLabelDone(
      await context.commandBus.execute(toDismissFoundLabelCommand(input)),
    ),
  ),
  rename: os.label.rename.handler(async ({ context, input }) =>
    toRenamedLabel(
      await context.commandBus.execute(toRenameLabelCommand(input)),
    ),
  ),
  hide: os.label.hide.handler(async ({ context, input }) =>
    toHiddenLabel(await context.commandBus.execute(toHideLabelCommand(input))),
  ),
  undoNames: os.label.undoNames.handler(async ({ context, input }) =>
    toLabelDone(
      await context.commandBus.execute(toUndoLabelNamesCommand(input)),
    ),
  ),
  watchChanges: os.label.watchChanges.handler(({ context, signal }) =>
    context.labels.watchChanges({ signal }),
  ),
};
