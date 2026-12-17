import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { EnterSignInCodeCommand } from "@repo/core/modules/claude-account/commands/enter-sign-in-code/enter-sign-in-code.command";

@CommandHandler(EnterSignInCodeCommand)
@Injectable()
export class EnterSignInCodeCommandHandler implements ICommandHandler<EnterSignInCodeCommand> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute({ props }: EnterSignInCodeCommand): Promise<void> {
    await this.accounts.enterSignInCode(props);
  }
}
