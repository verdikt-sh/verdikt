import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAnswerToolQuestionCommand,
  toCreateToolFileCommand,
  toGetToolCallSpaceQuery,
  toGetToolGuideQuery,
  toLastToolCallsInEverySpace,
  toListLastToolCallsInEverySpaceQuery,
  toListToolCallsInEverySpaceQuery,
  toToolCallSpace,
  toToolCallsInEverySpace,
  toGetToolQuery,
  toLastToolCalls,
  toListLastToolCallsQuery,
  toListTaskToolCallsQuery,
  toListToolCallsQuery,
  toListToolFilesQuery,
  toToolFiles,
  toListToolGroupsQuery,
  toListToolUsesQuery,
  toRemoveToolCommand,
  toRunToolCommand,
  toShowToolFileCommand,
  toStopToolCallCommand,
  toToolCalls,
  toToolQuestionAnswered,
  toToolRunAnswer,
  toToolDetailRead,
  toToolDone,
  toToolFileShown,
  toToolGroups,
  toToolGuide,
  toToolUses,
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
  guide: os.tool.guide.handler(async ({ context }) =>
    toToolGuide(await context.queryBus.execute(toGetToolGuideQuery())),
  ),
  createFile: os.tool.createFile.handler(async ({ context, input }) =>
    toToolFileShown(
      await context.commandBus.execute(toCreateToolFileCommand(input)),
    ),
  ),
  uses: os.tool.uses.handler(async ({ context }) =>
    toToolUses(await context.queryBus.execute(toListToolUsesQuery())),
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
    toToolRunAnswer(
      await context.commandBus.execute(toRunToolCommand(input, context.actor)),
    ),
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
  lastCalls: os.tool.lastCalls.handler(async ({ context, input }) =>
    toLastToolCalls(
      await context.queryBus.execute(toListLastToolCallsQuery(input)),
    ),
  ),
  callsInEverySpace: os.tool.callsInEverySpace.handler(
    async ({ context, input }) =>
      toToolCallsInEverySpace(
        await context.queryBus.execute(toListToolCallsInEverySpaceQuery(input)),
      ),
  ),
  lastCallsInEverySpace: os.tool.lastCallsInEverySpace.handler(
    async ({ context }) =>
      toLastToolCallsInEverySpace(
        await context.queryBus.execute(toListLastToolCallsInEverySpaceQuery()),
      ),
  ),
  spaceOfCall: os.tool.spaceOfCall.handler(async ({ context, input }) =>
    toToolCallSpace(
      await context.queryBus.execute(toGetToolCallSpaceQuery(input)),
    ),
  ),
  watchCalls: os.tool.watchCalls.handler(({ context, signal }) =>
    context.tools.watchCalls({ signal }),
  ),
  taskCalls: os.tool.taskCalls.handler(async ({ context, input }) =>
    toToolCalls(
      await context.queryBus.execute(toListTaskToolCallsQuery(input)),
    ),
  ),
  watchTaskCalls: os.tool.watchTaskCalls.handler(({ context, input, signal }) =>
    context.tools.watchTaskCalls(input.taskId, { signal }),
  ),
  watchQuestions: os.tool.watchQuestions.handler(({ context, signal }) =>
    context.tools.watchQuestions({ signal }),
  ),
  answer: os.tool.answer.handler(async ({ context, input }) =>
    toToolQuestionAnswered(
      await context.commandBus.execute(toAnswerToolQuestionCommand(input)),
    ),
  ),
};
