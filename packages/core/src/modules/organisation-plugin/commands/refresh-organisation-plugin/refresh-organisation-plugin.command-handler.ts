import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RefreshOrganisationPluginCommand } from "@repo/core/modules/organisation-plugin/commands/refresh-organisation-plugin/refresh-organisation-plugin.command";
import { PluginRefreshService } from "@repo/core/modules/organisation-plugin/services/plugin-refresh/plugin-refresh.service";

@CommandHandler(RefreshOrganisationPluginCommand)
@Injectable()
export class RefreshOrganisationPluginCommandHandler implements ICommandHandler<RefreshOrganisationPluginCommand> {
  public constructor(private readonly refreshes: PluginRefreshService) {}

  public execute(_command: RefreshOrganisationPluginCommand): Promise<void> {
    this.refreshes.request();
    return Promise.resolve();
  }
}
