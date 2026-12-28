import { Inject, Injectable } from "@nestjs/common";
import {
  AGENT_PROVIDERS,
  type AgentProviderPort,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AGENT_BEFORE_NAMES } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { defaultAgentAmong } from "@repo/sdk/default-agent";

@Injectable()
export class DefaultAgentService {
  public constructor(
    @Inject(AGENT_PROVIDERS)
    private readonly providers: readonly AgentProviderPort[],
    private readonly preferences: PreferenceService,
  ) {}

  public async read(): Promise<string> {
    const chosen = await this.preferences.get("defaultAgent");
    const looked: { id: string; isMissing: boolean }[] = [];
    for (const agent of this.inOrder(chosen)) {
      const isMissing = (await agent.find()) === null;
      looked.push({ id: agent.description.id, isMissing });
      if (!isMissing) {
        break;
      }
    }
    return (
      defaultAgentAmong(looked, chosen) ??
      this.providers[0]?.description.id ??
      AGENT_BEFORE_NAMES
    );
  }

  private inOrder(chosen: string | null): readonly AgentProviderPort[] {
    return this.providers.toSorted(
      (one, other) =>
        Number(other.description.id === chosen) -
        Number(one.description.id === chosen),
    );
  }
}
