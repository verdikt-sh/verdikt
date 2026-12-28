import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toCommandInstall,
  toGetCommandLauncherQuery,
  toInstallCommandLauncherCommand,
  toRemoveCommandLauncherCommand,
} from "@repo/host/rpc/mappers/command-install.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const commandInstallRouter = {
  get: os.commandInstall.get.handler(async ({ context }) =>
    toCommandInstall(
      await context.queryBus.execute(toGetCommandLauncherQuery()),
    ),
  ),
  install: os.commandInstall.install.handler(async ({ context }) =>
    toCommandInstall(
      await context.commandBus.execute(toInstallCommandLauncherCommand()),
    ),
  ),
  remove: os.commandInstall.remove.handler(async ({ context }) =>
    toCommandInstall(
      await context.commandBus.execute(toRemoveCommandLauncherCommand()),
    ),
  ),
};
