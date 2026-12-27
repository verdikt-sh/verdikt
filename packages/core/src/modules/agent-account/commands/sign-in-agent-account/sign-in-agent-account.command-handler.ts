import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { SignInAgentAccountCommand } from "@repo/core/modules/agent-account/commands/sign-in-agent-account/sign-in-agent-account.command";

@CommandHandler(SignInAgentAccountCommand)
@Injectable()
export class SignInAgentAccountCommandHandler implements ICommandHandler<SignInAgentAccountCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({ props }: SignInAgentAccountCommand): Promise<void> {
    await this.accounts.signIn(props);
  }
}
