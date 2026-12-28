import { Injectable } from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TASK_AGENT } from "@repo/core/modules/session/session.service";
import {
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
    const [preferred, models] = await Promise.all([
      chosen ?? this.preferred(),
      this.agents
        .find(chosen?.id ?? TASK_AGENT)
        ?.models?.list({ fresh: false }) ?? null,
    ]);
    return startChoiceFrom(preferred, models);
  }

  private async preferred(): Promise<StartPreferences> {
    const [model, effort, permissionMode, fastMode] = await Promise.all([
      this.preferences.get("model"),
      this.preferences.get("effort"),
      this.preferences.get("permissionMode"),
      this.preferences.get("fastMode"),
    ]);
    return { model, effort, permissionMode, fastMode };
  }
}
