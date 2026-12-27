import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { EnterSignInCodeCommand } from "@repo/core/modules/agent-account/commands/enter-sign-in-code/enter-sign-in-code.command";

@CommandHandler(EnterSignInCodeCommand)
@Injectable()
export class EnterSignInCodeCommandHandler implements ICommandHandler<EnterSignInCodeCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({ props }: EnterSignInCodeCommand): Promise<void> {
    await this.accounts.enterCode(props);
  }
}
