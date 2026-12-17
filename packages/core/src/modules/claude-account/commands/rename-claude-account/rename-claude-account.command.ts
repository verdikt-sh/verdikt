import { Command } from "@nestjs/cqrs";
import type { RenameClaudeAccountResponseDto } from "@repo/core/modules/claude-account/commands/rename-claude-account/rename-claude-account.response.dto";

export interface RenameClaudeAccountProps {
  accountId: string;
  name: string;
}

export class RenameClaudeAccountCommand extends Command<RenameClaudeAccountResponseDto> {
  public constructor(public readonly props: RenameClaudeAccountProps) {
    super();
  }
}
