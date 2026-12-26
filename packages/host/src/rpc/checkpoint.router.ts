import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toCountRunCodesQuery,
  toGetPutBackQuery,
  toGetRestartCodeQuery,
  toGetRunCodeFileQuery,
  toGetRunCodeQuery,
  toGetWorkFromQuery,
  toListRunCodesQuery,
  toPutBackRead,
  toPutBackSeen,
  toReadPutBackCommand,
  toRestartCode,
  toRunCode,
  toRunCodeCounts,
  toRunCodeFileDiff,
  toRunCodes,
  toWorkedFrom,
  toWorkFromRunCommand,
  toWorkFromView,
} from "@repo/host/rpc/mappers/checkpoint.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const checkpointRouter = {
  putBack: os.checkpoint.putBack.handler(async ({ context, input }) =>
    toPutBackRead(await context.queryBus.execute(toGetPutBackQuery(input))),
  ),
  putBackSeen: os.checkpoint.putBackSeen.handler(async ({ context, input }) =>
    toPutBackSeen(
      await context.commandBus.execute(toReadPutBackCommand(input)),
    ),
  ),
  runCodes: os.checkpoint.runCodes.handler(async ({ context, input }) =>
    toRunCodes(await context.queryBus.execute(toListRunCodesQuery(input))),
  ),
  runCodeCounts: os.checkpoint.runCodeCounts.handler(
    async ({ context, input }) =>
      toRunCodeCounts(
        await context.queryBus.execute(toCountRunCodesQuery(input)),
      ),
  ),
  runCode: os.checkpoint.runCode.handler(async ({ context, input }) =>
    toRunCode(await context.queryBus.execute(toGetRunCodeQuery(input))),
  ),
  runCodeFile: os.checkpoint.runCodeFile.handler(async ({ context, input }) =>
    toRunCodeFileDiff(
      await context.queryBus.execute(toGetRunCodeFileQuery(input)),
    ),
  ),
  restartCode: os.checkpoint.restartCode.handler(async ({ context, input }) =>
    toRestartCode(await context.queryBus.execute(toGetRestartCodeQuery(input))),
  ),
  workFromView: os.checkpoint.workFromView.handler(async ({ context, input }) =>
    toWorkFromView(await context.queryBus.execute(toGetWorkFromQuery(input))),
  ),
  workFrom: os.checkpoint.workFrom.handler(async ({ context, input }) =>
    toWorkedFrom(await context.commandBus.execute(toWorkFromRunCommand(input))),
  ),
};
