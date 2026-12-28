import { Injectable } from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TASK_AGENT } from "@repo/core/modules/session/session.service";
import { type StartChoice, startChoiceFrom } from "@repo/sdk/start-choice";

@Injectable()
export class TaskStartChoiceService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly agents: AgentProviderService,
  ) {}

  public async read(): Promise<StartChoice> {
    const [model, effort, permissionMode, fastMode, models] = await Promise.all(
      [
        this.preferences.get("model"),
        this.preferences.get("effort"),
        this.preferences.get("permissionMode"),
        this.preferences.get("fastMode"),
        this.agents.get(TASK_AGENT).models?.list({ fresh: false }) ?? null,
      ],
    );
    return startChoiceFrom({ model, effort, permissionMode, fastMode }, models);
  }
}
