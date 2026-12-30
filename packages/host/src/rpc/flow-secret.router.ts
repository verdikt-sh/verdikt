import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toDeleteSecretCommand,
  toKeepSecretsInFileCommand,
  toListSecretsInEverySpaceQuery,
  toListSecretsQuery,
  toSecretDeleted,
  toSecretSet,
  toSecretsBySpace,
  toSecretsInFile,
  toSetSecretCommand,
} from "@repo/host/rpc/mappers/flow-secret.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const flowSecretRouter = {
  list: os.flowSecret.list.handler(async ({ context, input }) =>
    toSecretsBySpace(await context.queryBus.execute(toListSecretsQuery(input))),
  ),
  listInEverySpace: os.flowSecret.listInEverySpace.handler(
    async ({ context }) =>
      toSecretsBySpace(
        await context.queryBus.execute(toListSecretsInEverySpaceQuery()),
      ),
  ),
  set: os.flowSecret.set.handler(async ({ context, input }) =>
    toSecretSet(await context.commandBus.execute(toSetSecretCommand(input))),
  ),
  delete: os.flowSecret.delete.handler(async ({ context, input }) =>
    toSecretDeleted(
      await context.commandBus.execute(toDeleteSecretCommand(input)),
    ),
  ),
  keepInFile: os.flowSecret.keepInFile.handler(async ({ context }) =>
    toSecretsInFile(
      await context.commandBus.execute(toKeepSecretsInFileCommand()),
    ),
  ),
};
