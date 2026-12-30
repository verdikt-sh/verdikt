import { Injectable } from "@nestjs/common";
import type { FoundSecret } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import {
  type ShownTool,
  type ToolStartQuestion,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

export interface StartTools {
  branch: string | null;
  questions: ToolStartQuestion[];
  canLeaveOut: boolean;
  secrets: FoundSecret[];
}

@Injectable()
export class StartToolsService {
  public constructor(private readonly tools: ToolService) {}

  public async askedAt(
    { tools: used, trusts: { asked } }: FlowLaunch,
    from: { taskId: string | null },
  ): Promise<StartTools | null> {
    const shown = asked ?? used;
    if (shown === null) {
      return null;
    }
    const [questions, found] = await Promise.all([
      asked === null ? [] : this.tools.startQuestions(asked),
      used === null ? [] : this.tools.startSecrets(used, from),
    ]);
    const secrets = found.filter(({ ready }) => !ready);
    return questions.length === 0 && secrets.length === 0
      ? null
      : {
          branch: shown.branch,
          questions,
          canLeaveOut: !questions.some(({ name }) =>
            shown.needed.includes(name),
          ),
          secrets,
        };
  }

  public async askedByHand(
    asked: LaunchTools | null,
  ): Promise<StartTools | null> {
    const questions =
      asked === null ? [] : await this.tools.startQuestions(asked);
    return asked === null || questions.length === 0
      ? null
      : { branch: asked.branch, questions, canLeaveOut: true, secrets: [] };
  }

  public trust(
    asked: LaunchTools | null,
    shown: readonly ShownTool[],
  ): Promise<number> {
    return asked === null || shown.length === 0
      ? Promise.resolve(0)
      : this.tools.trustShown(asked, shown);
  }
}
