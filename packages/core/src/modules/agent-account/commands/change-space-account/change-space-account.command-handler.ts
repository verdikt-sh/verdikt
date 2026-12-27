import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { ChangeSpaceAccountCommand } from "@repo/core/modules/agent-account/commands/change-space-account/change-space-account.command";

@CommandHandler(ChangeSpaceAccountCommand)
@Injectable()
export class ChangeSpaceAccountCommandHandler implements ICommandHandler<ChangeSpaceAccountCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({ props }: ChangeSpaceAccountCommand): Promise<void> {
    await this.accounts.changeSpaceAccount(props);
  }
}
