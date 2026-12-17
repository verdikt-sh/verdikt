import { Command } from "@nestjs/cqrs";

export interface RemoveClaudeAccountProps {
  accountId: string;
}

export class RemoveClaudeAccountCommand extends Command<void> {
  public constructor(public readonly props: RemoveClaudeAccountProps) {
    super();
  }
}
