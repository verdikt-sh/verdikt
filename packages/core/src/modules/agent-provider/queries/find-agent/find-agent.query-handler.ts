import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { FindAgentQuery } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.query";
import type { FindAgentResponseDto } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.response.dto";

@QueryHandler(FindAgentQuery)
@Injectable()
export class FindAgentQueryHandler implements IQueryHandler<FindAgentQuery> {
  public constructor(private readonly agents: AgentProviderService) {}

  public async execute({
    props,
  }: FindAgentQuery): Promise<FindAgentResponseDto> {
    const found = await this.agents.get(props.agent).find();
    return {
      installation:
        found === null ? null : { path: found.path, version: found.version },
    };
  }
}
