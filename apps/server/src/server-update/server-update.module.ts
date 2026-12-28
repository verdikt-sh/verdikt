import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsModule } from "~/accounts/accounts.module";
import { GithubPublishedReleaseAdapter } from "~/server-update/adapters/published-release/github-published-release.adapter";
import {
  PUBLISHED_RELEASE_PORT,
  type PublishedReleasePort,
} from "~/server-update/adapters/published-release/published-release.port";
import {
  SERVER_UPDATE_PORT,
  type ServerUpdatePort,
} from "~/server-update/adapters/server-update/server-update.port";
import { UpdateWays } from "~/server-update/adapters/server-update/update-ways";
import { StartServerUpdateCommandHandler } from "~/server-update/commands/start-server-update/start-server-update.command-handler";
import { GetServerUpdateQueryHandler } from "~/server-update/queries/get-server-update/get-server-update.query-handler";
import { ServerUpdateService } from "~/server-update/server-update.service";

@Module({
  imports: [AccountsModule],
  providers: [
    {
      provide: SERVER_UPDATE_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): ServerUpdatePort =>
        new UpdateWays((name) => config.findSetting(name)).open(
          logging.child({ context: "server-update" }),
        ),
      inject: [CoreConfigService, LoggingService],
    },
    {
      provide: PUBLISHED_RELEASE_PORT,
      useFactory: (): PublishedReleasePort =>
        new GithubPublishedReleaseAdapter(),
    },
    ServerUpdateService,
    StartServerUpdateCommandHandler,
    GetServerUpdateQueryHandler,
  ],
})
export class ServerUpdateModule {}
