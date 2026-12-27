import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { AddAgentAccountCommand } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.command";
import type { AddAgentAccountResponseDto } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.response.dto";

@CommandHandler(AddAgentAccountCommand)
@Injectable()
export class AddAgentAccountCommandHandler implements ICommandHandler<AddAgentAccountCommand> {
  public constructor(private readonly accounts: AgentAccountService) {}

  public async execute({
    props,
  }: AddAgentAccountCommand): Promise<AddAgentAccountResponseDto> {
    return this.accounts.add(props);
  }
}
