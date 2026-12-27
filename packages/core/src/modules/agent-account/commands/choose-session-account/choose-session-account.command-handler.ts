import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ChooseSessionAccountCommand } from "@repo/core/modules/agent-account/commands/choose-session-account/choose-session-account.command";

@CommandHandler(ChooseSessionAccountCommand)
@Injectable()
export class ChooseSessionAccountCommandHandler implements ICommandHandler<ChooseSessionAccountCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({ props }: ChooseSessionAccountCommand): Promise<void> {
    await this.accounts.chooseForSession(props);
  }
}
