import { Module, type Type } from "@nestjs/common";
import {
  ACCOUNT_PROVIDERS,
  type AccountProviderPort,
  type AccountProviders,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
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
import { ownAccountIdOf } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { ListedAgentWithAccounts } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AccountResolutionDomainService } from "@repo/core/modules/agent-account/domain/services/account-resolution/account-resolution.domain-service";
import { GetAgentAccountOverviewQueryHandler } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.query-handler";
import { GetSpaceChangeFactsQueryHandler } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.query-handler";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountListService } from "@repo/core/modules/agent-account/services/account-list/account-list.service";
import { AccountMembershipService } from "@repo/core/modules/agent-account/services/account-membership/account-membership.service";
import { AccountOverviewService } from "@repo/core/modules/agent-account/services/account-overview/account-overview.service";
import { AccountProvidersService } from "@repo/core/modules/agent-account/services/account-providers/account-providers.service";
import { AccountSignInService } from "@repo/core/modules/agent-account/services/account-sign-in/account-sign-in.service";
import { AccountStateService } from "@repo/core/modules/agent-account/services/account-state/account-state.service";
import { RunningSessionsService } from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import { SpaceAccountsService } from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";
import { SpaceChangeService } from "@repo/core/modules/agent-account/services/space-change/space-change.service";
import { StartAccountService } from "@repo/core/modules/agent-account/services/start-account/start-account.service";
import { CoreClaudeAccountModule } from "@repo/core/modules/claude-account/claude-account.module";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { CoreCodexAccountModule } from "@repo/core/modules/codex-account/codex-account.module";
import { CodexAccountService } from "@repo/core/modules/codex-account/codex-account.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreGrokAccountModule } from "@repo/core/modules/grok-account/grok-account.module";
import { GrokAccountService } from "@repo/core/modules/grok-account/grok-account.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";

interface AccountsModule {
  module: Type;
  service: Type<{ accounts(): AccountProviderPort }>;
}

const ACCOUNTS: Readonly<Record<ListedAgentWithAccounts, AccountsModule>> = {
  claude: { module: CoreClaudeAccountModule, service: ClaudeAccountService },
  codex: { module: CoreCodexAccountModule, service: CodexAccountService },
  grok: { module: CoreGrokAccountModule, service: GrokAccountService },
};

function fakeOf(
  agent: string,
  real: AccountProviderPort,
): FakeAccountProviderAdapter {
  return new FakeAccountProviderAdapter({
    agent,
    own: () => real.conversationsOf({ id: ownAccountIdOf(agent), own: true }),
  });
}

@Module({
  imports: [
    ...Object.values(ACCOUNTS).map(({ module }) => module),
    CorePreferenceModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(AGENT_ACCOUNT_DB),
    {
      provide: ACCOUNT_PROVIDERS,
      useFactory: (
        config: CoreConfigService,
        ...services: { accounts(): AccountProviderPort }[]
      ): AccountProviders => {
        const agents = Object.keys(ACCOUNTS);
        const isFake = config.getAdapterMode() === "fake";
        return new Map(
          services.map((service, at) => {
            const agent = agents[at] ?? "";
            const real = service.accounts();
            return [agent, isFake ? fakeOf(agent, real) : real];
          }),
        );
      },
      inject: [
        CoreConfigService,
        ...Object.values(ACCOUNTS).map(({ service }) => service),
      ],
    },
    AccountResolutionDomainService,
    AccountChangesService,
    AccountListService,
    AccountProvidersService,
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
