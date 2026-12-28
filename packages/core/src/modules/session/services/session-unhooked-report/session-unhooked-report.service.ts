import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  type AgentConversation,
  type AgentEvent,
  type HookFacts,
  NO_HOOK_FACTS,
  type UnhookedReport,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  TRANSCRIPT_PORT,
  type TranscriptLine,
  type TranscriptPort,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";
import {
  type HookEventSource,
  hookEventsOf,
} from "@repo/core/modules/session/mappers/session-hook-events.mapper";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  UNHOOKED_REPORT_TIMINGS,
  type UnhookedReportTimings,
} from "@repo/core/modules/session/services/session-unhooked-report/session-unhooked-report.config";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

const LINES_PER_READ = 1000;

const CONVERSATION_FILE_EVENT = "ConversationFile";

const ENDS_THE_REPLY: ReadonlySet<AgentEvent> = new Set([
  "reply-ended",
  "reply-failed",
  "reply-interrupted",
  "session-ended",
]);

export interface HookHeard {
  event: AgentEvent;
  facts: HookFacts;
  source: Omit<HookEventSource, "sessionId">;
  conversation: AgentConversation;
}

interface FollowedReply {
  file: string;
  promptId: string;
  questions: Set<string>;
  conversationId: string | null;
  source: Omit<HookEventSource, "sessionId">;
  unhookedIn: (line: string) => UnhookedReport | null;
}

interface Followed {
  sessionId: string;
  reply: FollowedReply;
}

interface ReadUpTo {
  file: string;
  offset: number;
}

@Injectable()
export class SessionUnhookedReportService {
  private readonly logger: LoggerPort;
  private readonly replies = new Map<string, FollowedReply>();
  private readonly reads = new Map<string, ReadUpTo>();

  public constructor(
    @Inject(TRANSCRIPT_PORT) private readonly transcript: TranscriptPort,
    @Inject(UNHOOKED_REPORT_TIMINGS)
    private readonly timings: UnhookedReportTimings,
    private readonly writer: SessionWriteService,
    private readonly status: SessionStatusService,
    private readonly log: SessionEventLogService,
    private readonly events: EventBus,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-unhooked-report" });
  }

  public heard(
    sessionId: string,
    { event, facts, source, conversation }: HookHeard,
  ): void {
    const { unhookedIn } = conversation;
    if (unhookedIn === null) {
      return;
    }
    if (ENDS_THE_REPLY.has(event)) {
      this.ended(sessionId);
      return;
    }
    if (event === "tool-started" && facts.asksUser) {
      this.replies.get(sessionId)?.questions.add(facts.toolUseId ?? "");
      return;
    }
    const { promptId, conversationFile: file } = facts;
    if (event !== "prompt-submitted" || promptId === null || file === null) {
      return;
    }
    const reply = {
      file,
      promptId,
      questions: new Set<string>(),
      conversationId: facts.conversationId,
      source,
      unhookedIn,
    };
    this.replies.set(sessionId, reply);
    void this.follow(sessionId, reply);
  }

  public ended(sessionId: string): void {
    this.replies.delete(sessionId);
  }

  public close(sessionId: string): void {
    this.ended(sessionId);
    this.reads.delete(sessionId);
  }

  private async follow(sessionId: string, reply: FollowedReply): Promise<void> {
    const read = this.readOf(sessionId, reply.file);
    let warned = false;
    while (this.isUnderWay({ sessionId, reply })) {
      await delay(this.timings.everyMs, undefined, { ref: false });
      try {
        await this.readOn(read, { sessionId, reply });
      } catch (error) {
        if (!warned) {
          warned = true;
          this.logger.warn("the conversation of a session cannot be followed", {
            sessionId,
            err: error,
          });
        }
      }
    }
  }

  private readOf(sessionId: string, file: string): ReadUpTo {
    const earlier = this.reads.get(sessionId) ?? null;
    if (earlier?.file === file) {
      return earlier;
    }
    const read = { file, offset: 0 };
    this.reads.set(sessionId, read);
    return read;
  }

  private async readOn(read: ReadUpTo, followed: Followed): Promise<void> {
    let lines: readonly TranscriptLine[] = [];
    do {
      lines = await this.transcript.linesFrom({
        file: read.file,
        offset: read.offset,
        maxLines: LINES_PER_READ,
      });
      for (const line of lines) {
        if (!this.isUnderWay(followed)) {
          return;
        }
        read.offset = line.end;
        const report = followed.reply.unhookedIn(line.text);
        if (report !== null && this.isOf(followed.reply, report)) {
          this.told(followed, report);
        }
      }
    } while (lines.length === LINES_PER_READ);
  }

  private isUnderWay({ sessionId, reply }: Followed): boolean {
    return this.replies.get(sessionId) === reply;
  }

  private told(followed: Followed, report: UnhookedReport): void {
    const { sessionId } = followed;
    this.writer
      .run(sessionId, (queued) => this.apply(queued, { followed, report }))
      .catch((error: unknown) => {
        this.logger.error(
          "what a conversation file told could not be applied",
          { sessionId, event: report.event, err: error },
        );
      });
  }

  private async apply(
    queued: QueuedSession,
    {
      followed,
      report: { event, promptId, toolUseId },
    }: { followed: Followed; report: UnhookedReport },
  ): Promise<void> {
    if (!this.isUnderWay(followed)) {
      return;
    }
    const { sessionId, reply } = followed;
    const { conversationId } = reply;
    const facts = { ...NO_HOOK_FACTS, conversationId, promptId, toolUseId };
    const status = await this.status.report(queued, {
      event,
      facts,
      ask: null,
    });
    if (ENDS_THE_REPLY.has(event)) {
      this.ended(sessionId);
    }
    this.log.record({
      sessionId,
      conversationId,
      n: 0,
      event: CONVERSATION_FILE_EVENT,
      status,
      body: { event },
      bytes: null,
      at: this.clock.now(),
    });
    this.events.publishAll(
      hookEventsOf(event, { source: { ...reply.source, sessionId }, facts }),
    );
  }

  private isOf(
    { promptId, questions }: FollowedReply,
    report: UnhookedReport,
  ): boolean {
    return report.event === "reply-failed"
      ? report.promptId === promptId
      : questions.has(report.toolUseId ?? "");
  }
}
