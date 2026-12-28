import { Injectable } from "@nestjs/common";
import type {
  FlowCheckVerdict,
  FrictionVerdict,
  OutputVerdict,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { SessionFrictionService } from "@repo/core/modules/session/services/session-friction/session-friction.service";
import { SessionHookAnswersService } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

export interface SessionGestures {
  friction(text: string): Promise<FrictionVerdict>;
  output(text: string): Promise<OutputVerdict | null>;
  diagnostics(): Promise<string | null>;
  flowCheck(name: string): Promise<FlowCheckVerdict | null>;
}

@Injectable()
export class SessionGestureService {
  public constructor(
    private readonly frictions: SessionFrictionService,
    private readonly answers: SessionHookAnswersService,
    private readonly writer: SessionWriteService,
  ) {}

  public of(sessionId: string): SessionGestures {
    return {
      friction: async (text) => {
        const { taskId, model, agent } = await this.writer.found(sessionId);
        return this.frictions.report({
          taskId,
          sessionId,
          model,
          agent,
          agentVersion: null,
          text,
        });
      },
      output: async (text) => {
        const { stepIndex } = await this.writer.found(sessionId);
        return this.answers.outputOf({ step: { sessionId, stepIndex }, text });
      },
      diagnostics: () => this.answers.diagnosticsOf(sessionId),
      flowCheck: (name) => this.answers.flowCheckOf(sessionId, name),
    };
  }
}
