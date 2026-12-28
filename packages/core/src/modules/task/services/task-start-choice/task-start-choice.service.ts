import { Injectable } from "@nestjs/common";
import {
  AgentProviderService,
  keepsOwnPreferences,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  keptChoiceOf,
  type StartChoice,
  startChoiceFrom,
  type StartPreferences,
} from "@repo/sdk/start-choice";

export interface AgentChoice extends StartPreferences {
  id: string;
}

@Injectable()
export class TaskStartChoiceService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly agents: AgentProviderService,
  ) {}

  public async read(chosen: AgentChoice | null): Promise<StartChoice> {
    const agent = chosen?.id ?? (await this.agents.defaultAgent());
    const [preferred, models] = await Promise.all([
      chosen ?? this.preferredWith(agent),
      this.agents.find(agent)?.models?.list({ fresh: false }) ?? null,
    ]);
    return startChoiceFrom(preferred, models);
  }

  private async preferredWith(id: string): Promise<StartPreferences> {
    const [model, effort, permissionMode, fastMode, agentChoices] =
      await Promise.all([
        this.preferences.get("model"),
        this.preferences.get("effort"),
        this.preferences.get("permissionMode"),
        this.preferences.get("fastMode"),
        this.preferences.get("agentChoices"),
      ]);
    return keptChoiceOf(
      { model, effort, permissionMode, fastMode, agentChoices },
      { id, ownPreferences: keepsOwnPreferences(id) },
    );
  }
}
