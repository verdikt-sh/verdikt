import { Injectable } from "@nestjs/common";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { type StartChoice, startChoiceFrom } from "@repo/sdk/start-choice";

@Injectable()
export class TaskStartChoiceService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly claudeCode: ClaudeCodeService,
  ) {}

  public async read(): Promise<StartChoice> {
    const [model, effort, permissionMode, fastMode, models] = await Promise.all(
      [
        this.preferences.get("model"),
        this.preferences.get("effort"),
        this.preferences.get("permissionMode"),
        this.preferences.get("fastMode"),
        this.claudeCode.models({ fresh: false }),
      ],
    );
    return startChoiceFrom({ model, effort, permissionMode, fastMode }, models);
  }
}
