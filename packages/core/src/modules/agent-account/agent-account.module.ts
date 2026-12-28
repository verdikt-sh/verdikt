import { Module } from "@nestjs/common";
import {
  ACCOUNT_PROVIDER_PORT,
  type AccountProviderPort,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { ClaudeAccountProviderAdapter } from "@repo/core/modules/agent-account/adapters/account-provider/claude-account-provider.adapter";
import { FakeAccountProviderAdapter } from "@repo/core/modules/agent-account/adapters/account-provider/fake-account-provider.adapter";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { AddAgentAccountCommandHandler } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.command-handler";
import { CancelSignInCommandHandler } from "@repo/core/modules/agent-account/commands/cancel-sign-in/cancel-sign-in.command-handler";
import { ChangeSpaceAccountCommandHandler } from "@repo/core/modules/agent-account/commands/change-space-account/change-space-account.command-handler";
import { ChooseSessionAccountCommandHandler } from "@repo/core/modules/agent-account/commands/choose-session-account/choose-session-account.command-handler";
import { EnterSignInCodeCommandHandler } from "@repo/core/modules/agent-account/commands/enter-sign-in-code/enter-sign-in-code.command-handler";
import { RemoveAgentAccountCommandHandler } from "@repo/core/modules/agent-account/commands/remove-agent-account/remove-agent-account.command-handler";
import { SignInAgentAccountCommandHandler } from "@repo/core/modules/agent-account/commands/sign-in-agent-account/sign-in-agent-account.command-handler";
import { AGENT_ACCOUNT_DB } from "@repo/core/modules/agent-account/database/agent-account.tables";
import { OWN_ACCOUNT_ID } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AccountResolutionDomainService } from "@repo/core/modules/agent-account/domain/services/account-resolution/account-resolution.domain-service";
import { GetAgentAccountOverviewQueryHandler } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.query-handler";
import { GetSpaceChangeFactsQueryHandler } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.query-handler";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountListService } from "@repo/core/modules/agent-account/services/account-list/account-list.service";
import { AccountMembershipService } from "@repo/core/modules/agent-account/services/account-membership/account-membership.service";
import { AccountOverviewService } from "@repo/core/modules/agent-account/services/account-overview/account-overview.service";
import { AccountSignInService } from "@repo/core/modules/agent-account/services/account-sign-in/account-sign-in.service";
import { AccountStateService } from "@repo/core/modules/agent-account/services/account-state/account-state.service";
import { RunningSessionsService } from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import { SpaceAccountsService } from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";
import { SpaceChangeService } from "@repo/core/modules/agent-account/services/space-change/space-change.service";
import { StartAccountService } from "@repo/core/modules/agent-account/services/start-account/start-account.service";
import { CoreClaudeAccountModule } from "@repo/core/modules/claude-account/claude-account.module";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";

@Module({
  imports: [CoreClaudeAccountModule, CorePreferenceModule],
  providers: [
    CoreDatabaseModule.provideTables(AGENT_ACCOUNT_DB),
    {
      provide: ACCOUNT_PROVIDER_PORT,
      useFactory: (
        config: CoreConfigService,
        claude: ClaudeAccountService,
      ): AccountProviderPort =>
        config.getAdapterMode() === "fake"
          ? new FakeAccountProviderAdapter({
              own: () =>
                claude.conversationsOf({ id: OWN_ACCOUNT_ID, own: true }),
            })
          : new ClaudeAccountProviderAdapter(claude),
      inject: [CoreConfigService, ClaudeAccountService],
    },
    AccountResolutionDomainService,
    AccountChangesService,
    AccountListService,
    SpaceAccountsService,
    SessionChoicesService,
    AccountStateService,
    AccountSignInService,
    RunningSessionsService,
    StartAccountService,
    SpaceChangeService,
    AccountMembershipService,
    AccountOverviewService,
    AgentAccountService,
    AddAgentAccountCommandHandler,
    SignInAgentAccountCommandHandler,
    EnterSignInCodeCommandHandler,
    CancelSignInCommandHandler,
    RemoveAgentAccountCommandHandler,
    ChangeSpaceAccountCommandHandler,
    ChooseSessionAccountCommandHandler,
    GetAgentAccountOverviewQueryHandler,
    GetSpaceChangeFactsQueryHandler,
  ],
  exports: [AgentAccountService],
})
export class CoreAgentAccountModule {}
