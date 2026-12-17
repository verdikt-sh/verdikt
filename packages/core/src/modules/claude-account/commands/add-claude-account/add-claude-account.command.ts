import { Command } from "@nestjs/cqrs";
import type { AddClaudeAccountResponseDto } from "@repo/core/modules/claude-account/commands/add-claude-account/add-claude-account.response.dto";

export interface AddClaudeAccountProps {
  name: string;
}

export class AddClaudeAccountCommand extends Command<AddClaudeAccountResponseDto> {
  public constructor(public readonly props: AddClaudeAccountProps) {
    super();
  }
}
