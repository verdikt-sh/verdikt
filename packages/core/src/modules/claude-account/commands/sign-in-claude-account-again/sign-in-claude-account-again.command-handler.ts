import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { SignInClaudeAccountAgainCommand } from "@repo/core/modules/claude-account/commands/sign-in-claude-account-again/sign-in-claude-account-again.command";

@CommandHandler(SignInClaudeAccountAgainCommand)
@Injectable()
export class SignInClaudeAccountAgainCommandHandler implements ICommandHandler<SignInClaudeAccountAgainCommand> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute({
    props,
  }: SignInClaudeAccountAgainCommand): Promise<void> {
    await this.accounts.signInAgain(props);
  }
}
