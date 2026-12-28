import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { FindClaudeCodeQuery } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.query";
import type { FindClaudeCodeResponseDto } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.response.dto";

@QueryHandler(FindClaudeCodeQuery)
@Injectable()
export class FindClaudeCodeQueryHandler implements IQueryHandler<FindClaudeCodeQuery> {
  public constructor(private readonly claudeCode: ClaudeCodeService) {}

  public async execute(
    _query: FindClaudeCodeQuery,
  ): Promise<FindClaudeCodeResponseDto> {
    const found = await this.claudeCode.find();
    return {
      installation:
        found === null ? null : { agent: this.claudeCode.label, ...found },
    };
  }
}
