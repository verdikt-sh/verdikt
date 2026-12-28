import { Injectable } from "@nestjs/common";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import {
  type ScriptOfStep,
  ToolCallerService,
} from "@repo/core/modules/script/services/tool-caller/tool-caller.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type { WorktreePlace } from "@repo/core/modules/worktree/worktree.service";

export interface StepChannel {
  env: Record<string, string>;
  outputs: Record<string, string>;
  close: () => Promise<void>;
}

type ChannelStep = Pick<
  FlowScriptStepStartedEvent["props"],
  "attempt" | "declared" | "flow" | "runId" | "seq" | "taskId"
>;

@Injectable()
export class StepChannelService {
  public constructor(
    private readonly sessions: SessionService,
    private readonly secrets: FlowSecretService,
    private readonly toolCallers: ToolCallerService,
  ) {}

  public async open(
    step: ChannelStep,
    place: WorktreePlace,
  ): Promise<StepChannel> {
    const outputs: Record<string, string> = {};
    const script: ScriptOfStep = {
      taskId: step.taskId,
      runId: step.runId,
      stepSeq: step.seq,
      attempt: step.attempt,
      flow: step.flow,
    };
    let isOver = false;
    const { env, close } = await this.sessions.commandChannel({
      step: { taskId: step.taskId, runId: step.runId, seq: step.seq },
      declared: step.declared,
      onAnswer: null,
      onTool: this.toolCallers.ofScript(script, {
        place,
        isOver: () => isOver,
      }),
      onOutput: ({ key, value }) => {
        outputs[key] = this.secrets.maskText(value);
      },
    });
    return {
      env,
      outputs,
      close: async () => {
        isOver = true;
        close();
        await this.toolCallers.stepEnded(script);
      },
    };
  }
}
