import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { RenameClaudeAccountCommand } from "@repo/core/modules/claude-account/commands/rename-claude-account/rename-claude-account.command";
import type { RenameClaudeAccountResponseDto } from "@repo/core/modules/claude-account/commands/rename-claude-account/rename-claude-account.response.dto";

@CommandHandler(RenameClaudeAccountCommand)
@Injectable()
export class RenameClaudeAccountCommandHandler implements ICommandHandler<RenameClaudeAccountCommand> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute({
    props,
  }: RenameClaudeAccountCommand): Promise<RenameClaudeAccountResponseDto> {
    return this.accounts.rename(props);
  }
}
