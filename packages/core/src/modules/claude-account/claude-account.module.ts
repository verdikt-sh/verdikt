import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import {
  ACCOUNT_FOLDER_PORT,
  type AccountFolderPort,
} from "@repo/core/modules/claude-account/adapters/account-folder/account-folder.port";
import { InMemoryAccountFolderAdapter } from "@repo/core/modules/claude-account/adapters/account-folder/in-memory-account-folder.adapter";
import { NodeAccountFolderAdapter } from "@repo/core/modules/claude-account/adapters/account-folder/node-account-folder.adapter";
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
import { AccountFolderService } from "@repo/core/modules/claude-account/services/account-folder/account-folder.service";
import { CoreClaudeCodeModule } from "@repo/core/modules/claude-code/claude-code.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ProcessService } from "@repo/core/modules/process/process.service";

const ACCOUNTS_FOLDER = "claude-accounts";

function accountsRoot(config: CoreConfigService): string {
  return join(dirname(config.getSqlitePath()), ACCOUNTS_FOLDER);
}

@Module({
  imports: [CoreClaudeCodeModule],
  providers: [
    {
      provide: ACCOUNT_FOLDER_PORT,
      useFactory: (config: CoreConfigService): AccountFolderPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryAccountFolderAdapter()
          : new NodeAccountFolderAdapter({ root: accountsRoot(config) }),
      inject: [CoreConfigService],
    },
    {
      provide: CLAUDE_ACCOUNT_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
      ): ClaudeAccountPort =>
        config.getAdapterMode() === "fake"
          ? new FakeClaudeAccountAdapter()
          : new NodeClaudeAccountAdapter(processes, {
              signInFolder: join(accountsRoot(config), SIGN_IN_FOLDER),
              timeoutMs: CLAUDE_ACCOUNT_TIMEOUT_MS,
              signInTimeoutMs: SIGN_IN_TIMEOUT_MS,
              linkWaitMs: SIGN_IN_LINK_WAIT_MS,
            }),
      inject: [CoreConfigService, ProcessService],
    },
    AccountFolderService,
    ClaudeAccountService,
  ],
  exports: [ClaudeAccountService],
})
export class CoreClaudeAccountModule {}
