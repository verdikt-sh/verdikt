import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { keepsOwnPreferences } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import { ListAgentsQuery } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.query";
import type { ListAgentsResponseDto } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.response.dto";

@QueryHandler(ListAgentsQuery)
@Injectable()
export class ListAgentsQueryHandler implements IQueryHandler<ListAgentsQuery> {
  public constructor(private readonly agents: AgentProviderService) {}

  public execute(_query: ListAgentsQuery): Promise<ListAgentsResponseDto> {
    return Promise.resolve({
      agents: this.agents.all().map((agent) => {
        const { description } = agent;
        return {
          id: description.id,
          label: description.label,
          shortLabel: description.shortLabel,
          icon: description.icon,
          command: description.command,
          installCommand: description.installCommand,
          capabilities: this.agents.capabilitiesOf(agent),
          permissionModes: [...description.permissionModes],
          newLineKeys: description.newLineKeys,
          skillSign: agent.sessions?.skills?.sign ?? null,
          fastModeCost: description.fastModeCost,
          modelPrefixes: [...description.modelPrefixes],
          ownPreferences: keepsOwnPreferences(description.id),
        };
      }),
    });
  }
}
