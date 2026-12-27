import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { RemoveAgentAccountCommand } from "@repo/core/modules/agent-account/commands/remove-agent-account/remove-agent-account.command";

@CommandHandler(RemoveAgentAccountCommand)
@Injectable()
export class RemoveAgentAccountCommandHandler implements ICommandHandler<RemoveAgentAccountCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({ props }: RemoveAgentAccountCommand): Promise<void> {
    await this.accounts.remove(props);
  }
}
