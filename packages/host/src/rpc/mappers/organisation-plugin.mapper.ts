import { RefreshOrganisationPluginCommand } from "@repo/core/modules/organisation-plugin/commands/refresh-organisation-plugin/refresh-organisation-plugin.command";
import type { OrganisationPluginDone } from "@repo/sdk";

export function toRefreshOrganisationPluginCommand(): RefreshOrganisationPluginCommand {
  return new RefreshOrganisationPluginCommand();
}

export function toOrganisationPluginDone(_done: void): OrganisationPluginDone {
  return null;
}
