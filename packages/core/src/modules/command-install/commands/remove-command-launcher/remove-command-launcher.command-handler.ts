import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RemoveCommandLauncherCommand } from "@repo/core/modules/command-install/commands/remove-command-launcher/remove-command-launcher.command";
import type { RemoveCommandLauncherResponseDto } from "@repo/core/modules/command-install/commands/remove-command-launcher/remove-command-launcher.response.dto";
import { CommandLauncherPlaceService } from "@repo/core/modules/command-install/services/command-launcher-place/command-launcher-place.service";

@CommandHandler(RemoveCommandLauncherCommand)
@Injectable()
export class RemoveCommandLauncherCommandHandler implements ICommandHandler<RemoveCommandLauncherCommand> {
  public constructor(private readonly place: CommandLauncherPlaceService) {}

  public execute(
    _command: RemoveCommandLauncherCommand,
  ): Promise<RemoveCommandLauncherResponseDto> {
    return this.place.remove();
  }
}
