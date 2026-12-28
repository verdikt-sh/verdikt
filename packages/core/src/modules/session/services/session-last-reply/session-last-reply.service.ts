import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import type { AgentConversation } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  TRANSCRIPT_PORT,
  type TranscriptLine,
  type TranscriptPort,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";
import {
  LAST_REPLY_TIMINGS,
  type LastReplyTimings,
} from "@repo/core/modules/session/services/session-last-reply/session-last-reply.config";

const LINES_PER_READ = 1000;

interface LastReply {
  file: string;
  text: string;
  conversation: AgentConversation;
}

interface ReadUpTo {
  file: string;
  offset: number;
  answered: boolean | null;
}

@Injectable()
export class SessionLastReplyService {
  private readonly logger: LoggerPort;
  private readonly replies = new Map<string, LastReply>();
  private readonly waits = new Map<string, Promise<void>>();
  private readonly reads = new Map<string, ReadUpTo>();

  public constructor(
    @Inject(TRANSCRIPT_PORT) private readonly transcript: TranscriptPort,
    @Inject(LAST_REPLY_TIMINGS) private readonly timings: LastReplyTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-last-reply" });
  }

  public ended(sessionId: string, reply: LastReply): void {
    this.replies.set(sessionId, reply);
    this.waits.set(sessionId, this.appears(sessionId, reply));
  }

  public forget(sessionId: string): void {
    this.replies.delete(sessionId);
    this.waits.delete(sessionId);
  }

  public close(sessionId: string): void {
    this.forget(sessionId);
    this.reads.delete(sessionId);
  }

  public written(sessionId: string): Promise<void> {
    return this.waits.get(sessionId) ?? Promise.resolve();
  }

  private async appears(sessionId: string, reply: LastReply): Promise<void> {
    const read = this.readOf(sessionId, reply.file);
    try {
      for (let waited = 0; ; waited += this.timings.everyMs) {
        await this.readOn(read, reply);
        if (read.answered !== false || this.replies.get(sessionId) !== reply) {
          return;
        }
        if (waited >= this.timings.withinMs) {
          break;
        }
        await delay(this.timings.everyMs, undefined, { ref: false });
      }
      this.logger.warn("the last reply of a session was not written in time", {
        sessionId,
      });
    } catch (error) {
      this.logger.warn("the last reply of a session could not be waited for", {
        sessionId,
        err: error,
      });
    }
  }

  private readOf(sessionId: string, file: string): ReadUpTo {
    const earlier = this.reads.get(sessionId) ?? null;
    const read =
      earlier?.file === file
        ? { ...earlier, answered: earlier.answered === null ? null : false }
        : { file, offset: 0, answered: null };
    this.reads.set(sessionId, read);
    return read;
  }

  private async readOn(
    read: ReadUpTo,
    { text, conversation }: LastReply,
  ): Promise<void> {
    let lines: readonly TranscriptLine[] = [];
    do {
      lines = await this.transcript.linesFrom({
        file: read.file,
        offset: read.offset,
        maxLines: LINES_PER_READ,
      });
      for (const line of lines) {
        const message = conversation.turnIn(line.text);
        if (message !== null) {
          const said = message.from === "assistant" ? message.text : null;
          read.answered = said !== null && text.endsWith(said.trim());
        }
        read.offset = line.end;
      }
    } while (lines.length === LINES_PER_READ);
  }
}
