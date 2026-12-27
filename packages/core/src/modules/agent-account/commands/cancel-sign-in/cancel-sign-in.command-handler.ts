import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { CancelSignInCommand } from "@repo/core/modules/agent-account/commands/cancel-sign-in/cancel-sign-in.command";

@CommandHandler(CancelSignInCommand)
@Injectable()
export class CancelSignInCommandHandler implements ICommandHandler<CancelSignInCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({ props }: CancelSignInCommand): Promise<void> {
    await this.accounts.cancelSignIn(props);
  }
}
