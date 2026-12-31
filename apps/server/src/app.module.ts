import { type DynamicModule, Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import { CoreClockModule } from "@repo/core/modules/clock/clock.module";
import { CoreConfigModule } from "@repo/core/modules/config/config.module";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreHealthModule } from "@repo/core/modules/health/health.module";
import { CoreLoggingModule } from "@repo/core/modules/logging/logging.module";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { createPinoLogger } from "@repo/logging/logger";

import { AccessModule } from "~/access/access.module";
import { AccountsModule } from "~/accounts/accounts.module";
import { AuthModule } from "~/auth/auth.module";
import { CompatibilityModule } from "~/compatibility/compatibility.module";
import { ConversationsModule } from "~/conversations/conversations.module";
import { CostsModule } from "~/costs/costs.module";
import { FrictionsModule } from "~/frictions/frictions.module";
import { HealthModule } from "~/health/health.module";
import { HttpLoggingModule } from "~/http-logging/http-logging.module";
import { InsightsModule } from "~/insights/insights.module";
import { LinkPageModule } from "~/link-page/link-page.module";
import { LoadModule } from "~/load/load.module";
import { RpcModule } from "~/rpc/rpc.module";
import { SendingModule } from "~/sending/sending.module";
import { validateEnvironment } from "~/server-environment";
import { ServerUpdateModule } from "~/server-update/server-update.module";
import { SkillUsesModule } from "~/skill-uses/skill-uses.module";
import { StartupModule } from "~/startup/startup.module";
import { StorageModule } from "~/storage/storage.module";
import { SyncModule } from "~/sync/sync.module";

export const STDOUT = 1;

export const STDERR = 2;

export interface AppModuleOptions {
  logTo: typeof STDOUT | typeof STDERR;
}

@Module({})
export class AppModule {
  public static forRoot({ logTo }: AppModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreConfigModule.forRoot({
          configOptions: { validate: validateEnvironment },
        }),
        CoreLoggingModule.forRoot({
          service: "server",
          useFactory: (settings) =>
            createPinoLogger({ ...settings, destination: logTo }),
        }),
        CoreClockModule,
        CoreDatabaseModule.forPostgres({
          migrations: postgresMigrations,
          migrate: "on-demand",
        }),
        CqrsModule.forRoot(),
        CoreHealthModule,
        StartupModule,
        AccessModule,
        AuthModule,
        AccountsModule,
        SyncModule,
        ConversationsModule,
        LoadModule,
        SkillUsesModule,
        FrictionsModule,
        CostsModule,
        InsightsModule,
        StorageModule,
        SendingModule,
        ServerUpdateModule,
        HealthModule,
        CompatibilityModule,
        LinkPageModule,
        RpcModule,
        HttpLoggingModule,
      ],
    };
  }
}
