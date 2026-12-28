import { Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  CheckFlow,
  CommandArrival,
  FlowCheckVerdict,
  LabelTask,
  LabelVerdict,
  OutputVerdict,
  RunCommand,
  ToolArrival,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import type { OnToolRoute } from "@repo/core/modules/session/adapters/hook-receiver/tool-request.mapper";
import {
  type StepOutput,
  StepOutputDomainService,
} from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import type { CommandActor } from "@repo/core/modules/session/domain/session/command-actor.types";
import { LABEL_REFUSALS, readLabelParts } from "@repo/sdk/label";

export type AnswerDiagnostics = (sessionId: string) => Promise<string>;

export interface StepOutputKeys {
  labels: ReadonlyMap<string, string>;
  declared: readonly string[] | null;
  recorded: readonly string[];
}

export interface StepOutputSink {
  keysOf(sessionId: string): Promise<StepOutputKeys | null>;
  record(sessionId: string, output: StepOutput): Promise<void>;
}

export interface ActorArrival extends CommandArrival {
  tool: OnToolRoute | null;
}

export interface ActorCommands {
  run(actor: CommandActor, arrival: ActorArrival): Promise<void>;
  ended(actor: CommandActor): Promise<void>;
}

export type AnswerTool = (
  sessionId: string,
  arrival: ToolArrival,
) => Promise<ToolReply>;

export interface HookAnswersInput {
  commands?: ActorCommands;
  tool?: AnswerTool;
  flowCheck?: CheckFlow;
  label?: LabelTask;
  diagnostics?: AnswerDiagnostics;
  outputs?: StepOutputSink;
}

export const NO_STEP_OUTPUT_REFUSAL =
  "Only a step of a flow records outputs: this session runs none.";

function labelRefusalOf(
  { key, value }: StepOutput,
  labels: StepOutputKeys["labels"],
): string | null {
  const label = labels.get(key) ?? null;
  if (label === null || value.trim() === "") {
    return null;
  }
  const read = readLabelParts({ key: label, value });
  return read.kind === "refused"
    ? `The output ${key} is the label ${label} of this task and was not recorded. ${LABEL_REFUSALS[read.reason]}`
    : null;
}

@Injectable()
export class SessionHookAnswersService {
  private readonly logger: LoggerPort;
  private answerDiagnostics: AnswerDiagnostics | null = null;
  private outputSink: StepOutputSink | null = null;
  private checkFlow: CheckFlow | null = null;
  private labelTask: LabelTask | null = null;
  private actorCommands: ActorCommands | null = null;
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
    label,
    commands,
    tool,
  }: HookAnswersInput): void {
    this.actorCommands = commands ?? this.actorCommands;
    this.answerTool = tool ?? this.answerTool;
    this.labelTask = label ?? this.labelTask;
    this.checkFlow = flowCheck ?? this.checkFlow;
    this.answerDiagnostics = diagnostics ?? this.answerDiagnostics;
    this.outputSink = outputs ?? this.outputSink;
  }

  public stepOutputRefusal(output: StepOutput): string | null {
    return this.outputs.refusalOf(output);
  }

  public commandOf(
    actor: CommandActor,
    ofStep: OnToolRoute | null = null,
  ): RunCommand | null {
    const commands = this.actorCommands;
    const tool =
      actor.kind === "session"
        ? (arrival: ToolArrival) => this.toolOf(actor.sessionId, arrival)
        : ofStep;
    return commands === null
      ? null
      : (arrival) => commands.run(actor, { ...arrival, tool });
  }

  public commandsEnded(actor: CommandActor): void {
    this.actorCommands?.ended(actor).catch((error: unknown) => {
      this.logger.error("the commands of a step could not be ended", {
        err: error,
      });
    });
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

  public async labelOf(
    actor: CommandActor | null,
    text: string,
  ): Promise<LabelVerdict | null> {
    return actor === null || this.labelTask === null
      ? null
      : this.labelTask(actor, text);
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
    const refusal = labelRefusalOf(read.output, keys.labels);
    if (refusal !== null) {
      return { accepted: false, refusal, reason: "invalid" };
    }
    await sink.record(sessionId, read.output);
    return { accepted: true, refusal: null };
  }
}
