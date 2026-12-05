import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toOrganisationPluginDone,
  toRefreshOrganisationPluginCommand,
} from "@repo/host/rpc/mappers/organisation-plugin.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const organisationPluginRouter = {
  refresh: os.organisationPlugin.refresh.handler(async ({ context }) =>
    toOrganisationPluginDone(
      await context.commandBus.execute(toRefreshOrganisationPluginCommand()),
    ),
  ),
};
