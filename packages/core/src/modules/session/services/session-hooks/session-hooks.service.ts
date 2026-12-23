import { randomBytes } from "node:crypto";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { hookFactsOf } from "@repo/core/modules/session/adapters/hook-receiver/hook-body.mapper";
import {
  type CheckFlow,
  type FlowCheckArrival,
  type FlowCheckVerdict,
  type FrictionArrival,
  type FrictionVerdict,
  HOOK_RECEIVER_PORT,
  type HookReceiverPort,
  type HookReport,
  type OutputArrival,
  type OutputVerdict,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { FrictionSentenceDomainService } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { SessionAskDomainService } from "@repo/core/modules/session/domain/services/session-ask/session-ask.domain-service";
import {
  SkillCallDomainService,
  type StepPrompt,
} from "@repo/core/modules/session/domain/services/skill-call/skill-call.domain-service";
import {
  type StepOutput,
  StepOutputDomainService,
} from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import { FrictionReportedEvent } from "@repo/core/modules/session/domain/session/friction-reported.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
  type HookFacts,
  type SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import { hookEventsOf } from "@repo/core/modules/session/mappers/session-hook-events.mapper";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionReplyFinishService } from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.service";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionUsageService } from "@repo/core/modules/session/services/session-usage/session-usage.service";
import { SessionWorkflowRunService } from "@repo/core/modules/session/services/session-workflow-run/session-workflow-run.service";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

const TOKEN_BYTES = 32;

const SUBAGENT_STOP = "SubagentStop";

export type AnswerDiagnostics = (sessionId: string) => Promise<string>;

export interface StepOutputKeys {
  declared: readonly string[] | null;
  recorded: readonly string[];
}

export interface StepOutputSink {
  keysOf(sessionId: string): Promise<StepOutputKeys | null>;
  record(sessionId: string, output: StepOutput): Promise<void>;
}

export interface HookAnswersInput {
  flowCheck?: CheckFlow;
  diagnostics?: AnswerDiagnostics;
  outputs?: StepOutputSink;
}

export const NO_STEP_OUTPUT_REFUSAL =
  "Only a step of a flow records outputs: this session runs none.";

export interface SessionHooks {
  url: string;
  env: Record<string, string>;
}

interface ReceivedReport {
  queued: QueuedSession;
  report: HookReport;
  facts: HookFacts;
  at: Date;
}

export interface HooksOwner {
  taskId: string;
  stepIndex: number | null;
  model: string | null;
  effort: string | null;
  claudeCodeVersion: string | null;
}

interface StartHooks extends HooksOwner {
  token: string;
  stepPrompt: StepPrompt;
  lastN: number;
  reportedConversationId: string | null;
  conversationId: string | null;
  frictionsAt: Date[];
}

@Injectable()
export class SessionHooksService implements BeforeApplicationShutdown {
  private readonly logger: LoggerPort;
  private readonly starts = new Map<string, StartHooks>();
  private readonly sessionOfToken = new Map<string, string>();
  private answerDiagnostics: AnswerDiagnostics | null = null;
  private outputSink: StepOutputSink | null = null;
  private checkFlow: CheckFlow | null = null;

  public constructor(
    @Inject(HOOK_RECEIVER_PORT) private readonly receiver: HookReceiverPort,
    private readonly status: SessionStatusService,
    private readonly writer: SessionWriteService,
    private readonly events: EventBus,
    private readonly log: SessionEventLogService,
    private readonly conversations: SessionConversationService,
    private readonly clock: ClockService,
    private readonly reports: SessionStatusReportService,
    private readonly finishes: SessionReplyFinishService,
    private readonly asks: SessionAskDomainService,
    private readonly skillCalls: SkillCallDomainService,
    private readonly sentences: FrictionSentenceDomainService,
    private readonly outputs: StepOutputDomainService,
    private readonly usage: SessionUsageService,
    private readonly workflowRuns: SessionWorkflowRunService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-hooks" });
  }

  public async listen(): Promise<string | null> {
    try {
      return await this.receiver.listen({
        onReport: (report) => {
          this.received(report);
        },
        onFriction: (arrival) => this.reported(arrival),
        onDiagnostics: (token) => this.diagnosticsOf(token),
        onOutput: (arrival) => this.outputOf(arrival),
        onFlowCheck: (arrival) => this.flowCheckOf(arrival),
      });
    } catch (error) {
      this.logger.warn("the hook receiver could not listen", { err: error });
      return null;
    }
  }

  public async open(
    sessionId: string,
    owner: HooksOwner,
  ): Promise<SessionHooks | null> {
    const url = await this.listen();
    if (url === null) {
      return null;
    }
    this.close(sessionId);
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    this.receiver.admit(token);
    this.starts.set(sessionId, {
      ...owner,
      token,
      stepPrompt: { pending: owner.stepIndex !== null, promptId: null },
      lastN: 0,
      reportedConversationId: null,
      conversationId: null,
      frictionsAt: [],
    });
    this.sessionOfToken.set(token, sessionId);
    return {
      url,
      env: { [HOOK_TOKEN_VARIABLE]: token, [HOOK_URL_VARIABLE]: url },
    };
  }

  public answerHooksWith({
    diagnostics,
    outputs,
    flowCheck,
  }: HookAnswersInput): void {
    this.checkFlow = flowCheck ?? this.checkFlow;
    this.answerDiagnostics = diagnostics ?? this.answerDiagnostics;
    this.outputSink = outputs ?? this.outputSink;
  }

  public stepOutputRefusal(output: StepOutput): string | null {
    return this.outputs.refusalOf(output);
  }

  public close(sessionId: string): void {
    const start = this.starts.get(sessionId) ?? null;
    if (start === null) {
      return;
    }
    this.receiver.revoke(start.token);
    this.sessionOfToken.delete(start.token);
    this.starts.delete(sessionId);
    this.finishes.forget(sessionId);
    this.usage.forget(sessionId);
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.receiver.close();
  }

  private async diagnosticsOf(token: string): Promise<string | null> {
    const sessionId = this.sessionOfToken.get(token) ?? null;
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

  private async flowCheckOf(
    arrival: FlowCheckArrival,
  ): Promise<FlowCheckVerdict | null> {
    const sessionId = this.sessionOfToken.get(arrival.token) ?? null;
    return sessionId === null || this.checkFlow === null
      ? null
      : this.checkFlow(sessionId, arrival.name);
  }

  private async outputOf({
    token,
    text,
  }: OutputArrival): Promise<OutputVerdict | null> {
    const sessionId = this.sessionOfToken.get(token) ?? null;
    const start =
      sessionId === null ? null : (this.starts.get(sessionId) ?? null);
    if (sessionId === null || start === null) {
      return null;
    }
    const sink = this.outputSink;
    const keys =
      start.stepIndex === null || sink === null
        ? null
        : await sink.keysOf(sessionId);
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

  private reported(arrival: FrictionArrival): FrictionVerdict {
    const { token } = arrival;
    const sessionId = this.sessionOfToken.get(token) ?? null;
    const start =
      sessionId === null ? null : (this.starts.get(sessionId) ?? null);
    if (sessionId === null || start === null) {
      return {
        accepted: false,
        refusal: "This session has ended.",
        reason: "invalid",
      };
    }
    const reportedAt = this.clock.now();
    const read = this.sentences.read({
      text: arrival.text,
      earlier: start.frictionsAt,
      now: reportedAt,
    });
    if (read.sentence === null) {
      return { accepted: false, refusal: read.refusal, reason: read.reason };
    }
    start.frictionsAt = read.earlier;
    this.events.publish(
      new FrictionReportedEvent({
        taskId: start.taskId,
        sessionId,
        sentence: read.sentence,
        reportedAt,
        model: start.model,
        claudeCodeVersion: start.claudeCodeVersion,
      }),
    );
    return { accepted: true, refusal: null };
  }

  private received(report: HookReport): void {
    const sessionId = this.sessionOfToken.get(report.token) ?? null;
    const start =
      sessionId === null ? null : (this.starts.get(sessionId) ?? null);
    if (sessionId === null || start === null) {
      return;
    }
    const at = this.clock.now();
    const facts = hookFactsOf(report.body);
    const fresh = report.n > start.lastN;
    if (fresh) {
      start.lastN = report.n;
      const startsWork = this.status.startsWork({ event: report.event, facts });
      if (startsWork) {
        this.reports.forget(sessionId);
      }
      if (report.event !== SUBAGENT_STOP) {
        this.finishes.heard(sessionId, { n: report.n, startsWork });
      }
    }
    this.writer
      .run(sessionId, (queued) =>
        fresh
          ? this.apply({ queued, start, report, facts, at })
          : this.recordStale({ queued, report, facts, at }),
      )
      .catch((error: unknown) => {
        this.logger.error("a hook report could not be applied", {
          sessionId,
          event: report.event,
          err: error,
        });
      });
  }

  private async apply({
    queued,
    start,
    report,
    facts,
    at,
  }: ReceivedReport & { start: StartHooks }): Promise<void> {
    const before = await this.status.current(queued);
    const status = await this.status.report(queued, {
      event: report.event,
      facts,
    });
    this.record({ queued, report, facts, at }, status);
    if (status === "needs-input" && before !== "needs-input") {
      const ask = this.asks.askOf(report.event, report.body) ?? {
        ask: "permission",
        request: "",
      };
      this.events.publish(
        new SessionInputNeededEvent(
          start.taskId,
          queued.sessionId,
          ask.ask,
          ask.request,
        ),
      );
    }
    if (
      facts.conversationId !== null &&
      facts.conversationId !== start.reportedConversationId
    ) {
      start.reportedConversationId = facts.conversationId;
      await this.follow({
        queued,
        start,
        conversationId: facts.conversationId,
      });
    }
    if (facts.conversationId !== null && facts.conversationFile !== null) {
      await this.conversations.located(queued, {
        taskId: start.taskId,
        place: {
          conversationId: facts.conversationId,
          file: facts.conversationFile,
        },
      });
    }
    this.calledSkill({ queued, start, report, facts, at });
    void this.usage.heard(queued.sessionId, {
      event: report.event,
      file: facts.conversationFile,
      taskId: start.taskId,
    });
    if (
      report.event === "PostToolUse" &&
      (facts.workflowRunId ?? facts.workflowScriptPath) !== null
    ) {
      await this.workflowRuns.heard({ sessionId: queued.sessionId, facts });
    }
    if (report.event === "Stop") {
      this.conversations.replied(queued.sessionId);
    }
    const source = { ...start, sessionId: queued.sessionId };
    for (const event of hookEventsOf(report.event, { source, facts })) {
      this.events.publish(event);
    }
    if (report.event === "Stop") {
      this.finishes.stopped({
        taskId: start.taskId,
        sessionId: queued.sessionId,
        n: report.n,
        stop: this.asks.stopOf(report.body),
      });
    }
  }

  private calledSkill({
    queued,
    start,
    report,
    facts,
    at,
  }: ReceivedReport & { start: StartHooks }): void {
    if (report.event === "PostModelSwitch" && facts.switchedModel !== null) {
      start.model = facts.switchedModel;
    }
    const heard = {
      event: report.event,
      promptId: facts.promptId,
      step: start.stepPrompt,
    };
    const call = this.skillCalls.callOf({
      ...heard,
      skillCall: facts.skillCall,
    });
    start.stepPrompt = this.skillCalls.stepPromptAfter(heard);
    if (call === null) {
      return;
    }
    this.events.publish(
      new SessionSkillCalledEvent({
        taskId: start.taskId,
        sessionId: queued.sessionId,
        conversationId: facts.conversationId ?? start.conversationId,
        skill: call.skill,
        caller: call.caller,
        stepIndex: start.stepIndex,
        model: start.model,
        effort: facts.effortLevel ?? start.effort,
        at,
      }),
    );
  }

  private async recordStale(received: ReceivedReport): Promise<void> {
    const status = await this.status.current(received.queued);
    this.record(received, status);
  }

  private record(
    { queued, report, facts, at }: ReceivedReport,
    status: SessionStatus,
  ): void {
    this.log.record({
      sessionId: queued.sessionId,
      conversationId: facts.conversationId,
      n: report.n,
      event: report.event,
      status,
      body: report.body,
      bytes: report.bytes,
      at,
    });
  }

  private async follow({
    queued,
    start,
    conversationId,
  }: {
    queued: QueuedSession;
    start: StartHooks;
    conversationId: string;
  }): Promise<void> {
    try {
      await this.writer.write(queued, (session, at) =>
        session.converse(conversationId, at),
      );
      start.conversationId = conversationId;
    } catch (error) {
      this.logger.warn("the conversation a session moved to was not kept", {
        sessionId: queued.sessionId,
        err: error,
      });
    }
  }
}
