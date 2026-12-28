import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { AgentEvent } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { AgentConversation } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  TRANSCRIPT_PORT,
  type TranscriptLine,
  type TranscriptPort,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";
import { SessionTokensReachedEvent } from "@repo/core/modules/session/domain/session/session-tokens-reached.event";

const COUNTED_EVENTS: ReadonlySet<AgentEvent> = new Set([
  "tool-ended",
  "reply-ended",
]);

const STARTED: AgentEvent = "session-started";

const LINES_PER_READ = 1000;

export interface UsageHeard {
  event: AgentEvent;
  file: string | null;
  taskId: string;
  conversation: AgentConversation;
  goesOn: boolean;
}

interface CountedFile extends Pick<UsageHeard, "taskId" | "conversation"> {
  file: string;
  earlier: boolean;
}

interface TokenCount {
  limit: number;
  file: string | null;
  offset: number;
  messages: Set<string>;
  tokens: number;
  reached: boolean;
}

@Injectable()
export class SessionUsageService {
  private readonly logger: LoggerPort;
  private readonly counts = new Map<string, TokenCount>();
  private readonly reads = new KeyedQueue();

  public constructor(
    @Inject(TRANSCRIPT_PORT) private readonly transcript: TranscriptPort,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-usage" });
  }

  public limit(sessionId: string, tokens: number): void {
    const count = this.counts.get(sessionId) ?? null;
    if (count === null) {
      this.counts.set(sessionId, {
        limit: tokens,
        file: null,
        offset: 0,
        messages: new Set(),
        tokens: 0,
        reached: false,
      });
      return;
    }
    count.limit = tokens;
  }

  public forget(sessionId: string): void {
    this.counts.delete(sessionId);
  }

  public heard(
    sessionId: string,
    { event, file, taskId, conversation, goesOn }: UsageHeard,
  ): Promise<void> {
    const earlier = goesOn && event === STARTED;
    if (
      file === null ||
      !(earlier || COUNTED_EVENTS.has(event)) ||
      !this.counts.has(sessionId)
    ) {
      return Promise.resolve();
    }
    return this.reads
      .run(sessionId, () =>
        this.counted(sessionId, { file, taskId, conversation, earlier }),
      )
      .catch((error: unknown) => {
        this.logger.warn("the tokens of a session stay uncounted", {
          sessionId,
          err: error,
        });
      });
  }

  private async counted(
    sessionId: string,
    { file, taskId, conversation, earlier }: CountedFile,
  ): Promise<void> {
    const count = this.counts.get(sessionId) ?? null;
    if (count === null || count.reached) {
      return;
    }
    if (count.file !== file) {
      count.file = file;
      count.offset = 0;
    }
    let lines: readonly TranscriptLine[] = [];
    do {
      lines = await this.transcript.linesFrom({
        file,
        offset: count.offset,
        maxLines: LINES_PER_READ,
      });
      for (const line of lines) {
        const usage = conversation.usageIn(line.text);
        if (usage !== null && !count.messages.has(usage.messageId)) {
          count.messages.add(usage.messageId);
          count.tokens += earlier ? 0 : usage.tokens;
        }
        count.offset = line.end;
      }
    } while (lines.length === LINES_PER_READ);
    if (count.tokens >= count.limit) {
      count.reached = true;
      this.events.publish(new SessionTokensReachedEvent({ sessionId, taskId }));
    }
  }
}
