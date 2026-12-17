import { Query } from "@nestjs/cqrs";
import type { ListClaudeAccountsResponseDto } from "@repo/core/modules/claude-account/queries/list-claude-accounts/list-claude-accounts.response.dto";

export class ListClaudeAccountsQuery extends Query<ListClaudeAccountsResponseDto> {}
