import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

@Injectable()
export class SessionConversationMoveService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly writer: SessionWriteService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-conversation-move" });
  }

  public async movedTo(
    queued: QueuedSession,
    { taskId, conversationId }: { taskId: string; conversationId: string },
  ): Promise<void> {
    try {
      const left: SessionConversationLeftEvent[] = [];
      await this.writer.write(queued, (session, at) => {
        const { conversationId: earlier, conversationFile } = session;
        const moved = session.converse(conversationId, at);
        if (moved && conversationFile !== null) {
          left.push(
            new SessionConversationLeftEvent(
              taskId,
              queued.sessionId,
              earlier,
              conversationFile,
            ),
          );
        }
        return moved;
      });
      this.events.publishAll(left);
    } catch (error) {
      this.logger.warn("the conversation a session moved to was not kept", {
        sessionId: queued.sessionId,
        err: error,
      });
    }
  }
}
