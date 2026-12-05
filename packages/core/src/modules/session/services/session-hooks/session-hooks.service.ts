import { createHash, randomBytes } from "node:crypto";
import { isAbsolute } from "node:path";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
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
import { FrictionSentenceDomainService } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import { SessionAskDomainService } from "@repo/core/modules/session/domain/services/session-ask/session-ask.domain-service";
import { FrictionReportedEvent } from "@repo/core/modules/session/domain/session/friction-reported.event";
import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
  type HookFacts,
  type SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionReplyFinishService } from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.service";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";
import { z } from "zod";

const TOKEN_BYTES = 32;

const WRITING_TOOLS: readonly string[] = ["Write", "Edit", "MultiEdit"];

const optionalText = z.string().nullable().catch(null);

const hookBodySchema = z.object({
  session_id: z.uuid().nullable().catch(null),
  transcript_path: optionalText,
  tool_use_id: optionalText,
  tool_name: optionalText,
  tool_input: z.unknown().optional(),
  notification_type: optionalText,
  is_interrupt: z.boolean().catch(false),
  last_assistant_message: optionalText,
});

const writtenFileSchema = z.object({ file_path: z.string() });

const NO_FACTS: HookFacts = {
  conversationId: null,
  conversationFile: null,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  notificationType: null,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
};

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
  model: string;
  claudeCodeVersion: string | null;
}

interface StartHooks extends HooksOwner {
  token: string;
  lastN: number;
  reportedConversationId: string | null;
  conversationId: string | null;
}

function writtenFileOf(
  toolName: string | null,
  toolInput: unknown,
): string | null {
  if (toolName === null || !WRITING_TOOLS.includes(toolName)) {
    return null;
  }
  const input = writtenFileSchema.safeParse(toolInput);
  return input.success && isAbsolute(input.data.file_path)
    ? input.data.file_path
    : null;
}

function factsOf(body: unknown): HookFacts {
  const read = hookBodySchema.safeParse(body);
  if (!read.success) {
    return NO_FACTS;
  }
  const { data } = read;
  return {
    conversationId: data.session_id,
    conversationFile: data.transcript_path,
    toolUseId: data.tool_use_id,
    toolName: data.tool_name,
    toolInputDigest:
      data.tool_input === undefined
        ? null
        : createHash("sha256")
            .update(JSON.stringify(data.tool_input))
            .digest("hex"),
    notificationType: data.notification_type,
    interrupted: data.is_interrupt,
    writtenFile: writtenFileOf(data.tool_name, data.tool_input),
    lastAssistantMessage: data.last_assistant_message,
  };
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
    private readonly asks: SessionAskDomainService,
    private readonly sentences: FrictionSentenceDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-hooks" });
  }

  public async open(
    sessionId: string,
    owner: HooksOwner,
  ): Promise<SessionHooks | null> {
    let url: string;
    try {
      url = await this.receiver.listen({
        onReport: (report) => {
          this.received(report);
        },
        onFriction: (arrival) => this.reported(arrival),
      });
    } catch (error) {
      this.logger.warn("the hook receiver could not listen", { err: error });
      return null;
    }
    this.close(sessionId);
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    this.receiver.admit(token);
    this.starts.set(sessionId, {
      ...owner,
      token,
      lastN: 0,
      reportedConversationId: null,
      conversationId: null,
    });
    this.sessionOfToken.set(token, sessionId);
    return {
      url,
      env: { [HOOK_TOKEN_VARIABLE]: token, [HOOK_URL_VARIABLE]: url },
    };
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
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.receiver.close();
  }

  private reported({ token, text }: FrictionArrival): FrictionVerdict {
    const sessionId = this.sessionOfToken.get(token) ?? null;
    const start =
      sessionId === null ? null : (this.starts.get(sessionId) ?? null);
    if (sessionId === null || start === null) {
      return { accepted: false, refusal: "This session has ended." };
    }
    const read = this.sentences.read(text);
    if (read.sentence === null) {
      return { accepted: false, refusal: read.refusal };
    }
    this.events.publish(
      new FrictionReportedEvent({
        taskId: start.taskId,
        sessionId,
        sentence: read.sentence,
        reportedAt: this.clock.now(),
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
    const facts = factsOf(report.body);
    const fresh = report.n > start.lastN;
    if (fresh) {
      start.lastN = report.n;
      const startsWork = this.status.startsWork({ event: report.event, facts });
      if (startsWork) {
        this.reports.forget(sessionId);
      }
      this.finishes.heard(sessionId, { n: report.n, startsWork });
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
    if (report.event === "PostToolUse" && facts.writtenFile !== null) {
      this.events.publish(
        new SessionFileWrittenEvent(
          start.taskId,
          queued.sessionId,
          facts.writtenFile,
        ),
      );
    }
    if (report.event === "Stop") {
      this.conversations.replied(queued.sessionId);
      this.events.publish(
        new SessionReplyEndedEvent(
          start.taskId,
          queued.sessionId,
          start.conversationId,
          facts.conversationFile,
          facts.lastAssistantMessage,
          start.stepIndex,
        ),
      );
      this.finishes.stopped({
        taskId: start.taskId,
        sessionId: queued.sessionId,
        n: report.n,
        stop: this.asks.stopOf(report.body),
      });
    }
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
