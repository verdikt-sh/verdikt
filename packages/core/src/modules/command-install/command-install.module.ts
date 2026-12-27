import { Module } from "@nestjs/common";
import {
  COMMAND_FOLDER_PORT,
  type CommandFolderPort,
} from "@repo/core/modules/command-install/adapters/command-folder/command-folder.port";
import { InMemoryCommandFolderAdapter } from "@repo/core/modules/command-install/adapters/command-folder/in-memory-command-folder.adapter";
import { NodeCommandFolderAdapter } from "@repo/core/modules/command-install/adapters/command-folder/node-command-folder.adapter";
import { InstallCommandLauncherCommandHandler } from "@repo/core/modules/command-install/commands/install-command-launcher/install-command-launcher.command-handler";
import { RemoveCommandLauncherCommandHandler } from "@repo/core/modules/command-install/commands/remove-command-launcher/remove-command-launcher.command-handler";
import { CommandLauncherDomainService } from "@repo/core/modules/command-install/domain/services/command-launcher/command-launcher.domain-service";
import { GetCommandLauncherQueryHandler } from "@repo/core/modules/command-install/queries/get-command-launcher/get-command-launcher.query-handler";
import { CommandLauncherPlaceService } from "@repo/core/modules/command-install/services/command-launcher-place/command-launcher-place.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

@Module({
  providers: [
    {
      provide: COMMAND_FOLDER_PORT,
      useFactory: (config: CoreConfigService): CommandFolderPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryCommandFolderAdapter()
          : new NodeCommandFolderAdapter(),
      inject: [CoreConfigService],
    },
    CommandLauncherDomainService,
    CommandLauncherPlaceService,
    GetCommandLauncherQueryHandler,
    InstallCommandLauncherCommandHandler,
    RemoveCommandLauncherCommandHandler,
  ],
})
export class CoreCommandInstallModule {}
