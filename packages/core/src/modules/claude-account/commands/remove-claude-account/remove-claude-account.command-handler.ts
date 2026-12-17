import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { RemoveClaudeAccountCommand } from "@repo/core/modules/claude-account/commands/remove-claude-account/remove-claude-account.command";

@CommandHandler(RemoveClaudeAccountCommand)
@Injectable()
export class RemoveClaudeAccountCommandHandler implements ICommandHandler<RemoveClaudeAccountCommand> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute({ props }: RemoveClaudeAccountCommand): Promise<void> {
    await this.accounts.remove(props);
  }
}
