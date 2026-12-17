import { Command } from "@nestjs/cqrs";

export interface SignInClaudeAccountAgainProps {
  accountId: string;
}

export class SignInClaudeAccountAgainCommand extends Command<void> {
  public constructor(public readonly props: SignInClaudeAccountAgainProps) {
    super();
  }
}
