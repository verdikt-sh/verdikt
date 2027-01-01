import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toBoard,
  toGetBoardQuery,
  toGetMemberTaskQuery,
  toMemberDocumentBytes,
  toMemberDocumentPath,
  toMemberDocumentPathQuery,
  toMemberDocumentRead,
  toMemberTask,
  toPickedUpTask,
  toPickUpMemberTaskCommand,
  toPickUpRepo,
  toPickUpRepoQuery,
  toPutDown,
  toPutDownMemberTaskCommand,
  toReadMemberDocumentBytesQuery,
  toReadMemberDocumentQuery,
  toWarmedTask,
  toWarmMemberTaskCommand,
} from "@repo/host/rpc/mappers/team.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const teamRouter = {
  board: os.team.board.handler(async ({ context }) =>
    toBoard(await context.queryBus.execute(toGetBoardQuery())),
  ),
  watchBoard: os.team.watchBoard.handler(({ context, input, signal }) =>
    context.team.watchBoard(input, { signal }),
  ),
  task: os.team.task.handler(async ({ context, input }) =>
    toMemberTask(await context.queryBus.execute(toGetMemberTaskQuery(input))),
  ),
  watchTask: os.team.watchTask.handler(({ context, input, signal }) =>
    context.team.watchTask(input, { signal }),
  ),
  warmTask: os.team.warmTask.handler(async ({ context, input }) =>
    toWarmedTask(
      await context.commandBus.execute(toWarmMemberTaskCommand(input)),
    ),
  ),
  readDocument: os.team.readDocument.handler(async ({ context, input }) =>
    toMemberDocumentRead(
      await context.queryBus.execute(toReadMemberDocumentQuery(input)),
    ),
  ),
  readDocumentBytes: os.team.readDocumentBytes.handler(
    async ({ context, input }) =>
      toMemberDocumentBytes(
        await context.queryBus.execute(toReadMemberDocumentBytesQuery(input)),
      ),
  ),
  documentPath: os.team.documentPath.handler(async ({ context, input }) =>
    toMemberDocumentPath(
      await context.queryBus.execute(toMemberDocumentPathQuery(input)),
    ),
  ),
  pickUpRepo: os.team.pickUpRepo.handler(async ({ context, input }) =>
    toPickUpRepo(await context.queryBus.execute(toPickUpRepoQuery(input))),
  ),
  pickUp: os.team.pickUp.handler(async ({ context, input }) =>
    toPickedUpTask(
      await context.commandBus.execute(toPickUpMemberTaskCommand(input)),
    ),
  ),
  putDown: os.team.putDown.handler(async ({ context, input }) =>
    toPutDown(
      await context.commandBus.execute(toPutDownMemberTaskCommand(input)),
    ),
  ),
};
