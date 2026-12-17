import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { AddClaudeAccountCommand } from "@repo/core/modules/claude-account/commands/add-claude-account/add-claude-account.command";
import type { AddClaudeAccountResponseDto } from "@repo/core/modules/claude-account/commands/add-claude-account/add-claude-account.response.dto";

@CommandHandler(AddClaudeAccountCommand)
@Injectable()
export class AddClaudeAccountCommandHandler implements ICommandHandler<AddClaudeAccountCommand> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute({
    props,
  }: AddClaudeAccountCommand): Promise<AddClaudeAccountResponseDto> {
    return this.accounts.add(props);
  }
}
