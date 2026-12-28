import { Module } from "@nestjs/common";
import { CoreAccountFolderModule } from "@repo/core/modules/account-folder/account-folder.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeGrokAccountAdapter } from "@repo/core/modules/grok-account/adapters/grok-account/fake-grok-account.adapter";
import {
  GROK_ACCOUNT_PORT,
  type GrokAccountPort,
} from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.port";
import { NodeGrokAccountAdapter } from "@repo/core/modules/grok-account/adapters/grok-account/node-grok-account.adapter";
import { GROK_FOLDER_LAYOUT } from "@repo/core/modules/grok-account/domain/grok-folder/grok-folder.catalog";
import { GrokAccountService } from "@repo/core/modules/grok-account/grok-account.service";
import { CoreGrokModule } from "@repo/core/modules/grok/grok.module";
import { ProcessService } from "@repo/core/modules/process/process.service";

const STATUS_TIMEOUT_MS = 10_000;
const SIGN_IN_TIMEOUT_MS = 600_000;

@Module({
  imports: [
    CoreGrokModule,
    CoreAccountFolderModule.laidOutAs(GROK_FOLDER_LAYOUT),
  ],
  providers: [
    {
      provide: GROK_ACCOUNT_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
      ): GrokAccountPort =>
        config.getAdapterMode() === "fake"
          ? new FakeGrokAccountAdapter()
          : new NodeGrokAccountAdapter({
              processes,
              timeoutMs: STATUS_TIMEOUT_MS,
              signInTimeoutMs: SIGN_IN_TIMEOUT_MS,
            }),
      inject: [CoreConfigService, ProcessService],
    },
    GrokAccountService,
  ],
  exports: [GrokAccountService],
})
export class CoreGrokAccountModule {}
