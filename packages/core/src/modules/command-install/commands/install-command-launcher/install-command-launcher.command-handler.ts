import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { InstallCommandLauncherCommand } from "@repo/core/modules/command-install/commands/install-command-launcher/install-command-launcher.command";
import type { InstallCommandLauncherResponseDto } from "@repo/core/modules/command-install/commands/install-command-launcher/install-command-launcher.response.dto";
import { CommandLauncherPlaceService } from "@repo/core/modules/command-install/services/command-launcher-place/command-launcher-place.service";

@CommandHandler(InstallCommandLauncherCommand)
@Injectable()
export class InstallCommandLauncherCommandHandler implements ICommandHandler<InstallCommandLauncherCommand> {
  public constructor(private readonly place: CommandLauncherPlaceService) {}

  public execute(
    _command: InstallCommandLauncherCommand,
  ): Promise<InstallCommandLauncherResponseDto> {
    return this.place.install();
  }
}
