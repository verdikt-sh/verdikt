import { Inject, Injectable } from "@nestjs/common";
import {
  AGENT_PROVIDERS,
  type AgentProviderPort,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentNotSetUpException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";

export type {
  AgentConversation,
  AgentInstallation,
  AgentLaunch,
  AgentModel,
  AgentPrint,
  AgentProviderPort,
  AgentReport,
  AgentSessions,
  AgentStatus,
  AgentUnattendedRuns,
  ReadyAgent,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

@Injectable()
export class AgentProviderService {
  public constructor(
    @Inject(AGENT_PROVIDERS)
    private readonly providers: readonly AgentProviderPort[],
  ) {}

  public all(): readonly AgentProviderPort[] {
    return this.providers;
  }

  public find(id: string): AgentProviderPort | null {
    return (
      this.providers.find(({ description }) => description.id === id) ?? null
    );
  }

  public get(id: string): AgentProviderPort {
    const agent = this.find(id);
    if (agent === null) {
      throw new AgentNotSetUpException("no agent of this app has this id", {
        metadata: { agent: id },
      });
    }
    return agent;
  }

  public printer(): AgentProviderPort | null {
    return this.providers.find(({ print }) => print !== null) ?? null;
  }
}
