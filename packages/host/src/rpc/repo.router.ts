import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAddedRepo,
  toBranchList,
  toGetTaskStartQuery,
  toTaskStart,
  toChooseStartBranchCommand,
  toFetchAheadCommand,
  toListBranchesQuery,
  toAddRepoCommand,
  toAddRepoFolderCommand,
  toRepo,
  toDisconnectRepoCommand,
  toRepoDone,
  toListReposQuery,
  toRepoList,
} from "@repo/host/rpc/mappers/repo.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const repoRouter = {
  list: os.repo.list.handler(async ({ context }) =>
    toRepoList(await context.queryBus.execute(toListReposQuery())),
  ),
  add: os.repo.add.handler(async ({ context }) =>
    toAddedRepo(await context.commandBus.execute(toAddRepoCommand())),
  ),
  addFolder: os.repo.addFolder.handler(async ({ context, input }) =>
    toRepo(await context.commandBus.execute(toAddRepoFolderCommand(input))),
  ),
  disconnect: os.repo.disconnect.handler(async ({ context, input }) =>
    toRepoDone(
      await context.commandBus.execute(toDisconnectRepoCommand(input)),
    ),
  ),
  branches: os.repo.branches.handler(async ({ context, input }) =>
    toBranchList(await context.queryBus.execute(toListBranchesQuery(input))),
  ),
  taskStart: os.repo.taskStart.handler(async ({ context, input }) =>
    toTaskStart(await context.queryBus.execute(toGetTaskStartQuery(input))),
  ),
  startFrom: os.repo.startFrom.handler(async ({ context, input }) =>
    toRepoDone(
      await context.commandBus.execute(toChooseStartBranchCommand(input)),
    ),
  ),
  fetchAhead: os.repo.fetchAhead.handler(async ({ context, input }) =>
    toRepoDone(await context.commandBus.execute(toFetchAheadCommand(input))),
  ),
};
