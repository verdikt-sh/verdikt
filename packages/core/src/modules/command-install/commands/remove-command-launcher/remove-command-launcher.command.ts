import { Command } from "@nestjs/cqrs";
import type { RemoveCommandLauncherResponseDto } from "@repo/core/modules/command-install/commands/remove-command-launcher/remove-command-launcher.response.dto";

export class RemoveCommandLauncherCommand extends Command<RemoveCommandLauncherResponseDto> {}
