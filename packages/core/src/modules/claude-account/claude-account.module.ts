import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import {
  ACCOUNT_FOLDER_PORT,
  type AccountFolderPort,
} from "@repo/core/modules/claude-account/adapters/account-folder/account-folder.port";
import { InMemoryAccountFolderAdapter } from "@repo/core/modules/claude-account/adapters/account-folder/in-memory-account-folder.adapter";
import { NodeAccountFolderAdapter } from "@repo/core/modules/claude-account/adapters/account-folder/node-account-folder.adapter";
import {
  CLAUDE_AUTH_TIMEOUT_MS,
  SIGN_IN_FOLDER,
  SIGN_IN_LINK_WAIT_MS,
  SIGN_IN_TIMEOUT_MS,
} from "@repo/core/modules/claude-account/adapters/claude-auth/claude-auth.constants";
import {
  CLAUDE_AUTH_PORT,
  type ClaudeAuthPort,
} from "@repo/core/modules/claude-account/adapters/claude-auth/claude-auth.port";
import { FakeClaudeAuthAdapter } from "@repo/core/modules/claude-account/adapters/claude-auth/fake-claude-auth.adapter";
import { NodeClaudeAuthAdapter } from "@repo/core/modules/claude-account/adapters/claude-auth/node-claude-auth.adapter";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { AddClaudeAccountCommandHandler } from "@repo/core/modules/claude-account/commands/add-claude-account/add-claude-account.command-handler";
import { CancelSignInCommandHandler } from "@repo/core/modules/claude-account/commands/cancel-sign-in/cancel-sign-in.command-handler";
import { EnterSignInCodeCommandHandler } from "@repo/core/modules/claude-account/commands/enter-sign-in-code/enter-sign-in-code.command-handler";
import { RemoveClaudeAccountCommandHandler } from "@repo/core/modules/claude-account/commands/remove-claude-account/remove-claude-account.command-handler";
import { RenameClaudeAccountCommandHandler } from "@repo/core/modules/claude-account/commands/rename-claude-account/rename-claude-account.command-handler";
import { SignInClaudeAccountAgainCommandHandler } from "@repo/core/modules/claude-account/commands/sign-in-claude-account-again/sign-in-claude-account-again.command-handler";
import { CLAUDE_ACCOUNT_DB } from "@repo/core/modules/claude-account/database/claude-account.tables";
import { ClaudeAccountRepository } from "@repo/core/modules/claude-account/database/claude-account/claude-account.repository";
import { CLAUDE_ACCOUNT_REPOSITORY } from "@repo/core/modules/claude-account/database/claude-account/claude-account.repository.port";
import { AccountResolutionDomainService } from "@repo/core/modules/claude-account/domain/services/account-resolution/account-resolution.domain-service";
import { ListClaudeAccountsQueryHandler } from "@repo/core/modules/claude-account/queries/list-claude-accounts/list-claude-accounts.query-handler";
import { AccountFolderService } from "@repo/core/modules/claude-account/services/account-folder/account-folder.service";
import {
  ACCOUNT_CHOICE_SOURCES,
  DEFAULT_CHOICE_SOURCE,
} from "@repo/core/modules/claude-account/services/account-resolver/account-choice-source.port";
import { ClaudeAccountResolverService } from "@repo/core/modules/claude-account/services/account-resolver/claude-account-resolver.service";
import {
  NO_SESSIONS_ON_ACCOUNT,
  SESSIONS_ON_ACCOUNT,
} from "@repo/core/modules/claude-account/services/sessions-on-account/sessions-on-account.port";
import { SignInService } from "@repo/core/modules/claude-account/services/sign-in/sign-in.service";
import { CoreClaudeCodeModule } from "@repo/core/modules/claude-code/claude-code.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { ProcessService } from "@repo/core/modules/process/process.service";

const ACCOUNTS_FOLDER = "claude-accounts";

function accountsRoot(config: CoreConfigService): string {
  return join(dirname(config.getSqlitePath()), ACCOUNTS_FOLDER);
}

@Module({
  imports: [CoreClaudeCodeModule],
  providers: [
    CoreDatabaseModule.provideTables(CLAUDE_ACCOUNT_DB),
    { provide: CLAUDE_ACCOUNT_REPOSITORY, useClass: ClaudeAccountRepository },
    {
      provide: ACCOUNT_FOLDER_PORT,
      useFactory: (config: CoreConfigService): AccountFolderPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryAccountFolderAdapter()
          : new NodeAccountFolderAdapter({ root: accountsRoot(config) }),
      inject: [CoreConfigService],
    },
    {
      provide: CLAUDE_AUTH_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
      ): ClaudeAuthPort =>
        config.getAdapterMode() === "fake"
          ? new FakeClaudeAuthAdapter()
          : new NodeClaudeAuthAdapter(processes, {
              signInFolder: join(accountsRoot(config), SIGN_IN_FOLDER),
              timeoutMs: CLAUDE_AUTH_TIMEOUT_MS,
              signInTimeoutMs: SIGN_IN_TIMEOUT_MS,
              linkWaitMs: SIGN_IN_LINK_WAIT_MS,
            }),
      inject: [CoreConfigService, ProcessService],
    },
    { provide: ACCOUNT_CHOICE_SOURCES, useValue: [DEFAULT_CHOICE_SOURCE] },
    { provide: SESSIONS_ON_ACCOUNT, useValue: NO_SESSIONS_ON_ACCOUNT },
    AccountResolutionDomainService,
    ClaudeAccountResolverService,
    SignInService,
    AccountFolderService,
    ClaudeAccountService,
    ListClaudeAccountsQueryHandler,
    AddClaudeAccountCommandHandler,
    RenameClaudeAccountCommandHandler,
    SignInClaudeAccountAgainCommandHandler,
    EnterSignInCodeCommandHandler,
    CancelSignInCommandHandler,
    RemoveClaudeAccountCommandHandler,
  ],
  exports: [ClaudeAccountService],
})
export class CoreClaudeAccountModule {}
