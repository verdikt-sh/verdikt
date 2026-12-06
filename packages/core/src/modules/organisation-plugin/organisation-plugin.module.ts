import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/fake-organisation-plugin.adapter";
import { GitOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/git-organisation-plugin.adapter";
import {
  ORGANISATION_PLUGIN_PORT,
  type OrganisationPluginPort,
} from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { RefreshOrganisationPluginCommandHandler } from "@repo/core/modules/organisation-plugin/commands/refresh-organisation-plugin/refresh-organisation-plugin.command-handler";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { PluginRefreshService } from "@repo/core/modules/organisation-plugin/services/plugin-refresh/plugin-refresh.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

@Module({
  imports: [CorePreferenceModule],
  providers: [
    {
      provide: ORGANISATION_PLUGIN_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): OrganisationPluginPort => {
        if (config.getAdapterMode() === "fake") {
          return new FakeOrganisationPluginAdapter();
        }
        const origin = config.getOrganizationPluginOrigin();
        return new GitOrganisationPluginAdapter({
          processes,
          shell,
          logger: logging.child({ context: "organisation-plugin" }),
          origin,
          protocols: origin.startsWith("file:")
            ? ["https", "ssh", "file"]
            : ["https", "ssh"],
        });
      },
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    OrganisationPluginService,
    PluginRefreshService,
    RefreshOrganisationPluginCommandHandler,
  ],
  exports: [OrganisationPluginService],
})
export class CoreOrganisationPluginModule {}
