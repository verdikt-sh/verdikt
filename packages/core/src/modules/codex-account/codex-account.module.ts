import { Module } from "@nestjs/common";
import { CoreAccountFolderModule } from "@repo/core/modules/account-folder/account-folder.module";
import {
  CODEX_ACCOUNT_PORT,
  type CodexAccountPort,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.port";
import { FakeCodexAccountAdapter } from "@repo/core/modules/codex-account/adapters/codex-account/fake-codex-account.adapter";
import { NodeCodexAccountAdapter } from "@repo/core/modules/codex-account/adapters/codex-account/node-codex-account.adapter";
import { CodexAccountService } from "@repo/core/modules/codex-account/codex-account.service";
import { CODEX_FOLDER_LAYOUT } from "@repo/core/modules/codex-account/domain/codex-folder/codex-folder.catalog";
import { CoreCodexModule } from "@repo/core/modules/codex/codex.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const STATUS_TIMEOUT_MS = 10_000;
const SIGN_IN_TIMEOUT_MS = 600_000;

@Module({
  imports: [
    CoreCodexModule,
    CoreAccountFolderModule.laidOutAs(CODEX_FOLDER_LAYOUT),
  ],
  providers: [
    {
      provide: CODEX_ACCOUNT_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
      ): CodexAccountPort =>
        config.getAdapterMode() === "fake"
          ? new FakeCodexAccountAdapter()
          : new NodeCodexAccountAdapter({
              processes,
              shell,
              timeoutMs: STATUS_TIMEOUT_MS,
              signInTimeoutMs: SIGN_IN_TIMEOUT_MS,
            }),
      inject: [CoreConfigService, ProcessService, ShellEnvironmentService],
    },
    CodexAccountService,
  ],
  exports: [CodexAccountService],
})
export class CoreCodexAccountModule {}
