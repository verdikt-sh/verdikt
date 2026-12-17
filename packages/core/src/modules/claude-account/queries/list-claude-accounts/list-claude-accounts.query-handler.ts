import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { ListClaudeAccountsQuery } from "@repo/core/modules/claude-account/queries/list-claude-accounts/list-claude-accounts.query";
import type { ListClaudeAccountsResponseDto } from "@repo/core/modules/claude-account/queries/list-claude-accounts/list-claude-accounts.response.dto";

@QueryHandler(ListClaudeAccountsQuery)
@Injectable()
export class ListClaudeAccountsQueryHandler implements IQueryHandler<ListClaudeAccountsQuery> {
  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async execute(
    _query: ListClaudeAccountsQuery,
  ): Promise<ListClaudeAccountsResponseDto> {
    return { accounts: await this.accounts.list() };
  }
}
