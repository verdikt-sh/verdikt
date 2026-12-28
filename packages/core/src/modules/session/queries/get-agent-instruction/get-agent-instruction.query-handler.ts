import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { lineCount } from "@repo/core/libs/text/line-count";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import { GetAgentInstructionQuery } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.query";
import type { GetAgentInstructionResponseDto } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.response.dto";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";

@QueryHandler(GetAgentInstructionQuery)
@Injectable()
export class GetAgentInstructionQueryHandler implements IQueryHandler<GetAgentInstructionQuery> {
  public constructor(private readonly plugins: SessionPluginsService) {}

  public async execute(
    _query: GetAgentInstructionQuery,
  ): Promise<GetAgentInstructionResponseDto> {
    const { hasCommand } = await this.plugins.plugins();
    const text = hasCommand ? COMMANDING_AGENT_INSTRUCTION : AGENT_INSTRUCTION;
    return { text, lines: lineCount(text) };
  }
}
