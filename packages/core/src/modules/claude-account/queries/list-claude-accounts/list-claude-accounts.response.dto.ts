import type { ClaudeAccountView } from "@repo/core/modules/claude-account/domain/claude-account.types";

export interface ListClaudeAccountsResponseDto {
  accounts: ClaudeAccountView[];
}
