import { randomBytes } from "node:crypto";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type {
  AgentConversation,
  AgentEvent,
  AgentReport,
  HookFacts,
  AgentSessions,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type FrictionArrival,
  type FrictionVerdict,
  HOOK_RECEIVER_PORT,
  type HookReceiverPort,
  type HookReport,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  SkillCallDomainService,
  type StepPrompt,
} from "@repo/core/modules/session/domain/services/skill-call/skill-call.domain-service";
import type { CommandActor } from "@repo/core/modules/session/domain/session/command-actor.types";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
  type SessionPermissionMode,
  type SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  hookEventsOf,
  inputNeededBy,
} from "@repo/core/modules/session/mappers/session-hook-events.mapper";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionFrictionService } from "@repo/core/modules/session/services/session-friction/session-friction.service";
import { SessionHookAnswersService } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionLastReplyService } from "@repo/core/modules/session/services/session-last-reply/session-last-reply.service";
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

const SUBAGENT_ENDED = "subagent-ended";

export interface SessionHooks {
  url: string;
  env: Record<string, string>;
}

type ReadReport = AgentReport & { event: AgentEvent };

type KeptReport = Pick<ReceivedReport, "queued" | "report" | "at"> & {
  facts: HookFacts;
};

interface ReceivedReport {
  queued: QueuedSession;
  report: HookReport;
  read: ReadReport;
  at: Date;
}

export interface HooksOwner {
  taskId: string;
  stepIndex: number | null;
  playsStepPrompt: boolean;
  model: string | null;
  effort: string | null;
  agentId: string;
  agentVersion: string | null;
  agent: Pick<AgentSessions, "status" | "conversation"> | null;
}

interface StartHooks extends HooksOwner {
  token: string;
  stepPrompt: StepPrompt;
  lastN: number;
  reportedConversationId: string | null;
  conversationId: string | null;
  permissionMode: SessionPermissionMode | null;
}

@Injectable()
export class SessionHooksService implements BeforeApplicationShutdown {
  private readonly logger: LoggerPort;
  private readonly starts = new Map<string, StartHooks>();
  private readonly sessionOfToken = new Map<string, string>();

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
    private readonly lastReplies: SessionLastReplyService,
    private readonly skillCalls: SkillCallDomainService,
    private readonly frictions: SessionFrictionService,
    private readonly answers: SessionHookAnswersService,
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
        onDiagnostics: (token) =>
          this.answers.diagnosticsOf(this.sessionOfToken.get(token) ?? null),
        onOutput: ({ token, text }) => {
          const sessionId = this.sessionOfToken.get(token) ?? null;
          const start = this.starts.get(sessionId ?? "") ?? null;
          return this.answers.outputOf({
            step:
              sessionId === null || start === null
                ? null
                : { sessionId, stepIndex: start.stepIndex },
            text,
          });
        },
        commandOf: (token) => {
          const actor = this.actorOf(token);
          return actor === null ? null : this.answers.commandOf(actor);
        },
        onFlowCheck: ({ token, name }) =>
          this.answers.flowCheckOf(
            this.sessionOfToken.get(token) ?? null,
            name,
          ),
        onLabel: ({ token, text }) =>
          this.answers.labelOf(this.actorOf(token), text),
        onTool: (token, arrival) =>
          this.answers.toolOf(this.sessionOfToken.get(token) ?? null, arrival),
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
      stepPrompt: { pending: owner.playsStepPrompt, promptId: null },
      lastN: 0,
      reportedConversationId: null,
      conversationId: null,
      permissionMode: null,
    });
    this.sessionOfToken.set(token, sessionId);
    return {
      url,
      env: { [HOOK_TOKEN_VARIABLE]: token, [HOOK_URL_VARIABLE]: url },
    };
  }

  public permissionModeOf(sessionId: string): SessionPermissionMode | null {
    return this.starts.get(sessionId)?.permissionMode ?? null;
  }

  public close(sessionId: string): void {
    const start = this.starts.get(sessionId) ?? null;
    if (start === null) {
      return;
    }
    this.receiver.revoke(start.token);
    this.sessionOfToken.delete(start.token);
    this.starts.delete(sessionId);
    this.frictions.forget(sessionId);
    this.finishes.forget(sessionId);
    this.lastReplies.close(sessionId);
    this.usage.forget(sessionId);
  }

  public openSessions(): string[] {
    return [...this.starts.keys()];
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.receiver.close();
  }

  private actorOf(token: string): CommandActor | null {
    const sessionId = this.sessionOfToken.get(token) ?? null;
    const taskId = this.starts.get(sessionId ?? "")?.taskId ?? null;
    return sessionId === null || taskId === null
      ? null
      : { kind: "session", taskId, sessionId };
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
    return this.frictions.report({
      taskId: start.taskId,
      sessionId,
      model: start.model,
      agent: start.agentId,
      agentVersion: start.agentVersion,
      text: arrival.text,
    });
  }

  private received(told: HookReport): void {
    const sessionId = this.sessionOfToken.get(told.token) ?? null;
    const start =
      sessionId === null ? null : (this.starts.get(sessionId) ?? null);
    const read = start?.agent?.status?.read(told.event, told.body) ?? null;
    if (sessionId === null || start === null || read === null) {
      return;
    }
    const at = this.clock.now();
    const { event, facts } = read;
    if (event === null) {
      this.queued({ sessionId, event: told.event }, (queued) =>
        this.recordStale({ queued, report: told, facts, at }),
      );
      return;
    }
    const fresh = told.n > start.lastN;
    if (fresh) {
      start.lastN = told.n;
      start.permissionMode = facts.permissionMode ?? start.permissionMode;
      const startsWork = this.status.startsWork({ event, facts });
      if (startsWork) {
        this.reports.forget(sessionId);
        this.lastReplies.forget(sessionId);
      }
      if (event !== SUBAGENT_ENDED) {
        this.finishes.heard(sessionId, { n: told.n, startsWork });
      }
    }
    this.queued({ sessionId, event: told.event }, (queued) =>
      fresh && this.starts.get(sessionId) === start
        ? this.apply({
            queued,
            start,
            report: told,
            read: { ...read, event },
            at,
          })
        : this.recordStale({ queued, report: told, facts, at }),
    );
  }

  private queued(
    { sessionId, event }: { sessionId: string; event: string },
    write: (queued: QueuedSession) => Promise<void>,
  ): void {
    this.writer.run(sessionId, write).catch((error: unknown) => {
      this.logger.error("a hook report could not be applied", {
        sessionId,
        event,
        err: error,
      });
    });
  }

  private async apply({
    queued,
    start,
    report,
    read,
    at,
  }: ReceivedReport & { start: StartHooks }): Promise<void> {
    const { facts, ask } = read;
    const conversation = start.agent?.conversation ?? null;
    const before = await this.status.current(queued);
    const status = await this.status.report(queued, {
      event: read.event,
      facts,
      ask,
    });
    this.record({ queued, report, facts, at }, status);
    if (status === "needs-input" && before !== "needs-input") {
      this.events.publish(
        inputNeededBy(ask, {
          taskId: start.taskId,
          sessionId: queued.sessionId,
        }),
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
    if (
      conversation !== null &&
      facts.conversationId !== null &&
      facts.conversationFile !== null
    ) {
      await this.conversations.located(queued, {
        taskId: start.taskId,
        place: {
          conversationId: facts.conversationId,
          file: facts.conversationFile,
        },
        conversation,
      });
    }
    this.calledSkill({ queued, start, read, at });
    if (conversation !== null) {
      void this.usage.heard(queued.sessionId, {
        event: read.event,
        file: facts.conversationFile,
        taskId: start.taskId,
        conversation,
      });
    }
    if (
      read.event === "tool-ended" &&
      (facts.workflowRunId ?? facts.workflowScriptPath) !== null
    ) {
      await this.workflowRuns.heard({ sessionId: queued.sessionId, facts });
    }
    if (read.event === "reply-ended") {
      this.replied(queued.sessionId, { facts, conversation });
    }
    const source = { ...start, sessionId: queued.sessionId };
    for (const event of hookEventsOf(read.event, { source, facts })) {
      this.events.publish(event);
    }
    if (read.event === "reply-ended") {
      this.finishes.stopped({
        taskId: start.taskId,
        sessionId: queued.sessionId,
        n: report.n,
        stop: read.stop,
      });
    }
  }

  private replied(
    sessionId: string,
    {
      facts,
      conversation,
    }: { facts: AgentReport["facts"]; conversation: AgentConversation | null },
  ): void {
    this.conversations.replied(sessionId);
    if (
      conversation !== null &&
      facts.conversationFile !== null &&
      facts.lastAssistantMessage !== null
    ) {
      this.lastReplies.ended(sessionId, {
        file: facts.conversationFile,
        text: facts.lastAssistantMessage.trim(),
        conversation,
      });
    }
  }

  private calledSkill({
    queued,
    start,
    read: { event, facts },
    at,
  }: Omit<ReceivedReport, "report"> & { start: StartHooks }): void {
    if (event === "model-switched" && facts.switchedModel !== null) {
      start.model = facts.switchedModel;
    }
    const heard = {
      event,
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

  private async recordStale(received: KeptReport): Promise<void> {
    const status = await this.status.current(received.queued);
    this.record(received, status);
  }

  private record(
    { queued, report, facts, at }: KeptReport,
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
      const left: SessionConversationLeftEvent[] = [];
      await this.writer.write(queued, (session, at) => {
        const { conversationId: earlier, conversationFile } = session;
        const moved = session.converse(conversationId, at);
        if (moved && conversationFile !== null) {
          left.push(
            new SessionConversationLeftEvent(
              start.taskId,
              queued.sessionId,
              earlier,
              conversationFile,
            ),
          );
        }
        return moved;
      });
      start.conversationId = conversationId;
      this.events.publishAll(left);
    } catch (error) {
      this.logger.warn("the conversation a session moved to was not kept", {
        sessionId: queued.sessionId,
        err: error,
      });
    }
  }
}
