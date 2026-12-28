import { InstallCommandLauncherCommand } from "@repo/core/modules/command-install/commands/install-command-launcher/install-command-launcher.command";
import { RemoveCommandLauncherCommand } from "@repo/core/modules/command-install/commands/remove-command-launcher/remove-command-launcher.command";
import { GetCommandLauncherQuery } from "@repo/core/modules/command-install/queries/get-command-launcher/get-command-launcher.query";
import type { GetCommandLauncherResponseDto } from "@repo/core/modules/command-install/queries/get-command-launcher/get-command-launcher.response.dto";
import type { CommandInstall } from "@repo/sdk";

export function toGetCommandLauncherQuery(): GetCommandLauncherQuery {
  return new GetCommandLauncherQuery();
}

export function toInstallCommandLauncherCommand(): InstallCommandLauncherCommand {
  return new InstallCommandLauncherCommand();
}

export function toRemoveCommandLauncherCommand(): RemoveCommandLauncherCommand {
  return new RemoveCommandLauncherCommand();
}

export function toCommandInstall({
  name,
  state,
  file,
  onPath,
  pathLine,
}: GetCommandLauncherResponseDto): CommandInstall {
  return { name, state, file, onPath, pathLine };
}
