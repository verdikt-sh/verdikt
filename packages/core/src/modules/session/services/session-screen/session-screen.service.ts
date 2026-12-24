import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { messageSaidIn } from "@repo/core/modules/session/adapters/transcript/transcript-message.mapper";
import {
  TRANSCRIPT_PORT,
  type TranscriptPort,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";
import {
  SESSION_SCREEN_REPOSITORY,
  type SessionScreenRepositoryPort,
} from "@repo/core/modules/session/database/session-screen/session-screen.repository.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationScreenDomainService } from "@repo/core/modules/session/domain/services/conversation-screen/conversation-screen.domain-service";
import { SessionScreenAggregate } from "@repo/core/modules/session/domain/session-screen/session-screen.aggregate";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

const SESSION_SCREEN_MAX_CHARS = 256 * 1024;

const CONVERSATION_END_BYTES = 1024 * 1024;

@Injectable()
export class SessionScreenService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SESSION_SCREEN_REPOSITORY)
    private readonly screens: SessionScreenRepositoryPort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    @Inject(TRANSCRIPT_PORT) private readonly transcript: TranscriptPort,
    private readonly conversations: ConversationScreenDomainService,
    private readonly writer: SessionWriteService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-screen" });
  }

  public async kept(sessionId: string, screen: string): Promise<void> {
    if (screen.length > SESSION_SCREEN_MAX_CHARS) {
      this.logger.warn("the last screen of a session is too long to keep", {
        sessionId,
        chars: screen.length,
      });
      return;
    }
    try {
      await this.writer.run(sessionId, async () => {
        const session = await this.sessions.getById(sessionId);
        if (session === null || session.isArchived()) {
          return;
        }
        await this.screens.save(
          SessionScreenAggregate.keep({
            sessionId,
            taskId: session.taskId,
            screen,
            at: this.clock.now(),
          }),
        );
      });
    } catch (error) {
      this.logger.error("the last screen of a session could not be kept", {
        sessionId,
        err: error,
      });
    }
  }

  public async last(sessionId: string): Promise<string | null> {
    const kept = await this.screens.getById(sessionId);
    return kept === null || kept.isBlank()
      ? this.ofConversation(sessionId)
      : kept.screen;
  }

  public async forget(sessionId: string): Promise<void> {
    const kept = await this.screens.getById(sessionId);
    if (kept !== null) {
      await this.screens.delete(kept);
    }
  }

  public forgetTask(taskId: string): Promise<void> {
    return this.screens.deleteByTask(taskId);
  }

  private async ofConversation(sessionId: string): Promise<string | null> {
    const session = await this.sessions.getById(sessionId);
    const file = session?.conversationFile ?? null;
    if (file === null || session?.isArchived() === true) {
      return null;
    }
    try {
      const lines = await this.transcript.lastLines({
        file,
        maxBytes: CONVERSATION_END_BYTES,
      });
      return this.conversations.of(
        lines.flatMap((line) => messageSaidIn(line) ?? []),
      );
    } catch (error) {
      this.logger.warn("the conversation of a session could not be shown", {
        sessionId,
        err: error,
      });
      return null;
    }
  }
}
