import { Module } from "@nestjs/common";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { AddAgentAccountCommandHandler } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.command-handler";
import { CancelSignInCommandHandler } from "@repo/core/modules/agent-account/commands/cancel-sign-in/cancel-sign-in.command-handler";
import { ChangeSpaceAccountCommandHandler } from "@repo/core/modules/agent-account/commands/change-space-account/change-space-account.command-handler";
import { ChooseSessionAccountCommandHandler } from "@repo/core/modules/agent-account/commands/choose-session-account/choose-session-account.command-handler";
import { EnterSignInCodeCommandHandler } from "@repo/core/modules/agent-account/commands/enter-sign-in-code/enter-sign-in-code.command-handler";
import { RemoveAgentAccountCommandHandler } from "@repo/core/modules/agent-account/commands/remove-agent-account/remove-agent-account.command-handler";
import { SignInAgentAccountCommandHandler } from "@repo/core/modules/agent-account/commands/sign-in-agent-account/sign-in-agent-account.command-handler";
import { GetAgentAccountOverviewQueryHandler } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.query-handler";
import { GetSpaceChangeFactsQueryHandler } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.query-handler";

@Module({
  providers: [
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
