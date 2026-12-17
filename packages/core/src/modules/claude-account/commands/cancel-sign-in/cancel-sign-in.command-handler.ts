import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { CancelSignInCommand } from "@repo/core/modules/claude-account/commands/cancel-sign-in/cancel-sign-in.command";

@CommandHandler(CancelSignInCommand)
@Injectable()
export class CancelSignInCommandHandler implements ICommandHandler<CancelSignInCommand> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute({ props }: CancelSignInCommand): Promise<void> {
    await this.accounts.cancelSignIn(props);
  }
}
