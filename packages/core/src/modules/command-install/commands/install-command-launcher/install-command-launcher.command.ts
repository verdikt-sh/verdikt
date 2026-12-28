import { Command } from "@nestjs/cqrs";
import type { InstallCommandLauncherResponseDto } from "@repo/core/modules/command-install/commands/install-command-launcher/install-command-launcher.response.dto";

export class InstallCommandLauncherCommand extends Command<InstallCommandLauncherResponseDto> {}
