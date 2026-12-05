import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";

@EventsHandler(SessionReplyEndedEvent)
@Injectable()
export class StepAdvanceService implements IEventHandler<SessionReplyEndedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public handle(event: SessionReplyEndedEvent): void {
    this.flows
      .replyEnded({
        sessionId: event.sessionId,
        lastAssistantMessage: event.lastAssistantMessage,
        stepIndex: event.stepIndex,
      })
      .catch((error: unknown) => {
        this.logger.error("the next step could not start", {
          sessionId: event.sessionId,
          err: error,
        });
      });
  }
}
