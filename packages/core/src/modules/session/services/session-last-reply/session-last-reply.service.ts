import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { transcriptMessageOf } from "@repo/core/modules/session/adapters/transcript/transcript-message.mapper";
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
}

interface ReadUpTo {
  offset: number;
  answered: boolean | null;
}

@Injectable()
export class SessionLastReplyService {
  private readonly logger: LoggerPort;
  private readonly replies = new Map<string, LastReply>();

  public constructor(
    @Inject(TRANSCRIPT_PORT) private readonly transcript: TranscriptPort,
    @Inject(LAST_REPLY_TIMINGS) private readonly timings: LastReplyTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-last-reply" });
  }

  public ended(sessionId: string, reply: LastReply): void {
    this.replies.set(sessionId, reply);
  }

  public forget(sessionId: string): void {
    this.replies.delete(sessionId);
  }

  public async written(sessionId: string): Promise<void> {
    const reply = this.replies.get(sessionId) ?? null;
    if (reply === null) {
      return;
    }
    try {
      let read: ReadUpTo = { offset: 0, answered: null };
      for (let waited = 0; ; waited += this.timings.everyMs) {
        read = await this.readOn(reply, read);
        if (read.answered !== false || this.replies.get(sessionId) !== reply) {
          return;
        }
        if (waited >= this.timings.withinMs) {
          break;
        }
        await delay(this.timings.everyMs);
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

  private async readOn(
    { file, text }: LastReply,
    { offset, answered }: ReadUpTo,
  ): Promise<ReadUpTo> {
    const read = { offset, answered };
    let lines: readonly TranscriptLine[] = [];
    do {
      lines = await this.transcript.linesFrom({
        file,
        offset: read.offset,
        maxLines: LINES_PER_READ,
      });
      for (const line of lines) {
        const message = transcriptMessageOf(line.text);
        if (message !== null) {
          const said = message.from === "assistant" ? message.text : null;
          read.answered = said !== null && text.endsWith(said.trim());
        }
        read.offset = line.end;
      }
    } while (lines.length === LINES_PER_READ);
    return read;
  }
}
