import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import { CoreAccountFolderModule } from "@repo/core/modules/account-folder/account-folder.module";
import {
  CLAUDE_ACCOUNT_TIMEOUT_MS,
  SIGN_IN_FOLDER,
  SIGN_IN_LINK_WAIT_MS,
  SIGN_IN_TIMEOUT_MS,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.constants";
import {
  CLAUDE_ACCOUNT_PORT,
  type ClaudeAccountPort,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import { FakeClaudeAccountAdapter } from "@repo/core/modules/claude-account/adapters/claude-account/fake-claude-account.adapter";
import { NodeClaudeAccountAdapter } from "@repo/core/modules/claude-account/adapters/claude-account/node-claude-account.adapter";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { CLAUDE_FOLDER_LAYOUT } from "@repo/core/modules/claude-account/domain/claude-folder/claude-folder.catalog";
import { CoreClaudeCodeModule } from "@repo/core/modules/claude-code/claude-code.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ProcessService } from "@repo/core/modules/process/process.service";

@Module({
  imports: [
    CoreClaudeCodeModule,
    CoreAccountFolderModule.laidOutAs(CLAUDE_FOLDER_LAYOUT),
  ],
  providers: [
    {
      provide: CLAUDE_ACCOUNT_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
      ): ClaudeAccountPort =>
        config.getAdapterMode() === "fake"
          ? new FakeClaudeAccountAdapter()
          : new NodeClaudeAccountAdapter(processes, {
              signInFolder: join(
                dirname(config.getSqlitePath()),
                CLAUDE_FOLDER_LAYOUT.accounts,
                SIGN_IN_FOLDER,
              ),
              timeoutMs: CLAUDE_ACCOUNT_TIMEOUT_MS,
              signInTimeoutMs: SIGN_IN_TIMEOUT_MS,
              linkWaitMs: SIGN_IN_LINK_WAIT_MS,
            }),
      inject: [CoreConfigService, ProcessService],
    },
    ClaudeAccountService,
  ],
  exports: [ClaudeAccountService],
})
export class CoreClaudeAccountModule {}
