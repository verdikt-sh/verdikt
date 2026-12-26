import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAddedRepo,
  toBranchList,
  toChooseStartBranchCommand,
  toListBranchesQuery,
  toAddRepoCommand,
  toDisconnectRepoCommand,
  toRepoDone,
  toAgentFileOpened,
  toAgentFiles,
  toListAgentFilesQuery,
  toOpenAgentFileCommand,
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
  disconnect: os.repo.disconnect.handler(async ({ context, input }) =>
    toRepoDone(
      await context.commandBus.execute(toDisconnectRepoCommand(input)),
    ),
  ),
  branches: os.repo.branches.handler(async ({ context, input }) =>
    toBranchList(await context.queryBus.execute(toListBranchesQuery(input))),
  ),
  startFrom: os.repo.startFrom.handler(async ({ context, input }) =>
    toRepoDone(
      await context.commandBus.execute(toChooseStartBranchCommand(input)),
    ),
  ),
  agentFiles: os.repo.agentFiles.handler(async ({ context, input }) =>
    toAgentFiles(await context.queryBus.execute(toListAgentFilesQuery(input))),
  ),
  openAgentFile: os.repo.openAgentFile.handler(async ({ context, input }) =>
    toAgentFileOpened(
      await context.commandBus.execute(toOpenAgentFileCommand(input)),
    ),
  ),
};
