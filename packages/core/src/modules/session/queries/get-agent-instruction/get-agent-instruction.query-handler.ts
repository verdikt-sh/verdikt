import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { lineCount } from "@repo/core/libs/text/line-count";
import { AGENT_INSTRUCTION } from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import { GetAgentInstructionQuery } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.query";
import type { GetAgentInstructionResponseDto } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.response.dto";

@QueryHandler(GetAgentInstructionQuery)
@Injectable()
export class GetAgentInstructionQueryHandler implements IQueryHandler<GetAgentInstructionQuery> {
  public execute(
    _query: GetAgentInstructionQuery,
  ): Promise<GetAgentInstructionResponseDto> {
    return Promise.resolve({
      text: AGENT_INSTRUCTION,
      lines: lineCount(AGENT_INSTRUCTION),
    });
  }
}
