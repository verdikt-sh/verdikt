import { randomBytes } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import {
  HOOK_RECEIVER_PORT,
  type HookReceiverPort,
  type OnAnswerArrival,
  type OnOutputArrival,
  type OnToolArrival,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  type StepOutput,
  StepOutputDomainService,
} from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionHookAnswersService } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";

const TOKEN_BYTES = 32;

export interface CommandChannelStep {
  taskId: string;
  runId: string;
  seq: number;
}

export interface CommandChannelInput {
  step: CommandChannelStep | null;
  declared: readonly string[] | null;
  onOutput: (output: StepOutput) => void;
  onAnswer: OnAnswerArrival | null;
  onTool: OnToolArrival | null;
}

export interface CommandChannel {
  env: Record<string, string>;
  close: () => void;
}

@Injectable()
export class SessionCommandChannelService {
  public constructor(
    @Inject(HOOK_RECEIVER_PORT) private readonly receiver: HookReceiverPort,
    private readonly hooks: SessionHooksService,
    private readonly plugins: SessionPluginsService,
    private readonly outputs: StepOutputDomainService,
    private readonly answers: SessionHookAnswersService,
  ) {}

  public async open(input: CommandChannelInput): Promise<CommandChannel> {
    const [url, command, path] = await Promise.all([
      this.hooks.listen(),
      this.plugins.commandEnv(),
      input.step === null ? null : this.plugins.commandPath(),
    ]);
    if (url === null) {
      return { env: command, close: () => undefined };
    }
    const actor =
      input.step === null ? null : ({ kind: "step", ...input.step } as const);
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    this.receiver.admitChannel(token, {
      onOutput: this.arrivals(input),
      onAnswer: input.onAnswer,
      onCommand:
        actor === null ? null : this.answers.commandOf(actor, input.onTool),
      onTool: input.onTool,
      onLabel:
        actor === null ? null : (text) => this.answers.labelOf(actor, text),
    });
    return {
      env: {
        ...command,
        ...path?.env,
        [HOOK_URL_VARIABLE]: url,
        [HOOK_TOKEN_VARIABLE]: token,
      },
      close: () => {
        this.receiver.revoke(token);
        if (actor !== null) {
          this.answers.commandsEnded(actor);
        }
      },
    };
  }

  private arrivals({
    declared,
    onOutput,
  }: CommandChannelInput): OnOutputArrival {
    const keys = new Set<string>();
    return (text) => {
      const read = this.outputs.read({ text, keys, declared });
      if (read.output === null) {
        return { accepted: false, refusal: read.refusal, reason: read.reason };
      }
      keys.add(read.output.key);
      onOutput(read.output);
      return { accepted: true, refusal: null };
    };
  }
}
