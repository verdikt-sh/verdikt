import { Injectable } from "@nestjs/common";
import {
  type AgentCapability,
  type AgentName,
  AGENTS,
  TASK_AGENT,
} from "@repo/core/modules/session/domain/session/agent.catalog";

@Injectable()
export class StepAgentDomainService {
  public agentOf(agent: AgentName | null): AgentName {
    return agent ?? TASK_AGENT;
  }

  public isTaskAgent(agent: AgentName | null): boolean {
    return this.agentOf(agent) === TASK_AGENT;
  }

  public otherThanTask(agent: AgentName | null): AgentName | null {
    return this.isTaskAgent(agent) ? null : this.agentOf(agent);
  }

  public has(agent: AgentName, capability: AgentCapability): boolean {
    return AGENTS[agent].capabilities.includes(capability);
  }

  public labelOf(agent: AgentName): string {
    return AGENTS[agent].label;
  }

  public labelsWith(capability: AgentCapability): string {
    return Object.values(AGENTS)
      .filter(({ capabilities }) => capabilities.includes(capability))
      .map(({ label }) => label)
      .join(" and ");
  }
}
