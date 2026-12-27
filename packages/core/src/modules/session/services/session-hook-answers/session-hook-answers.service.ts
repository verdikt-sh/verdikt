import { Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  CheckFlow,
  FlowCheckVerdict,
  OutputVerdict,
  ToolArrival,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  type StepOutput,
  StepOutputDomainService,
} from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";

export type AnswerDiagnostics = (sessionId: string) => Promise<string>;

export interface StepOutputKeys {
  declared: readonly string[] | null;
  recorded: readonly string[];
}

export interface StepOutputSink {
  keysOf(sessionId: string): Promise<StepOutputKeys | null>;
  record(sessionId: string, output: StepOutput): Promise<void>;
}

export type AnswerTool = (
  sessionId: string,
  arrival: ToolArrival,
) => Promise<ToolReply>;

export interface HookAnswersInput {
  tool?: AnswerTool;
  flowCheck?: CheckFlow;
  diagnostics?: AnswerDiagnostics;
  outputs?: StepOutputSink;
}

export const NO_STEP_OUTPUT_REFUSAL =
  "Only a step of a flow records outputs: this session runs none.";

@Injectable()
export class SessionHookAnswersService {
  private readonly logger: LoggerPort;
  private answerDiagnostics: AnswerDiagnostics | null = null;
  private outputSink: StepOutputSink | null = null;
  private checkFlow: CheckFlow | null = null;
  private answerTool: AnswerTool | null = null;

  public constructor(
    private readonly outputs: StepOutputDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-hooks" });
  }

  public answerHooksWith({
    diagnostics,
    outputs,
    flowCheck,
    tool,
  }: HookAnswersInput): void {
    this.answerTool = tool ?? this.answerTool;
    this.checkFlow = flowCheck ?? this.checkFlow;
    this.answerDiagnostics = diagnostics ?? this.answerDiagnostics;
    this.outputSink = outputs ?? this.outputSink;
  }

  public stepOutputRefusal(output: StepOutput): string | null {
    return this.outputs.refusalOf(output);
  }

  public async diagnosticsOf(sessionId: string | null): Promise<string | null> {
    if (sessionId === null || this.answerDiagnostics === null) {
      return null;
    }
    try {
      return await this.answerDiagnostics(sessionId);
    } catch (error) {
      this.logger.error(
        "the diagnostics an agent asked for could not be gathered",
        { sessionId, err: error },
      );
      throw error;
    }
  }

  public async flowCheckOf(
    sessionId: string | null,
    name: string,
  ): Promise<FlowCheckVerdict | null> {
    return sessionId === null || this.checkFlow === null
      ? null
      : this.checkFlow(sessionId, name);
  }

  public async toolOf(
    sessionId: string | null,
    arrival: ToolArrival,
  ): Promise<ToolReply | null> {
    if (sessionId === null || this.answerTool === null) {
      return null;
    }
    try {
      return await this.answerTool(sessionId, arrival);
    } catch (error) {
      this.logger.error("the tool command of an agent could not be answered", {
        sessionId,
        err: error,
      });
      throw error;
    }
  }

  public async outputOf({
    step,
    text,
  }: {
    step: { sessionId: string; stepIndex: number | null } | null;
    text: string;
  }): Promise<OutputVerdict | null> {
    if (step === null) {
      return null;
    }
    const { sessionId, stepIndex } = step;
    const sink = this.outputSink;
    const keys =
      stepIndex === null || sink === null ? null : await sink.keysOf(sessionId);
    if (sink === null || keys === null) {
      return {
        accepted: false,
        refusal: NO_STEP_OUTPUT_REFUSAL,
        reason: "undeclared",
      };
    }
    const read = this.outputs.read({
      text,
      keys: new Set(keys.recorded),
      declared: keys.declared,
    });
    if (read.output === null) {
      return { accepted: false, refusal: read.refusal, reason: read.reason };
    }
    await sink.record(sessionId, read.output);
    return { accepted: true, refusal: null };
  }
}
