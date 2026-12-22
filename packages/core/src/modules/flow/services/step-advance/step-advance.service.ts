import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";

type ReplyEvent = SessionReplyEndedEvent | SessionReplyFailedEvent;

@EventsHandler(SessionReplyEndedEvent, SessionReplyFailedEvent)
@Injectable()
export class StepAdvanceService implements IEventHandler<ReplyEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    private readonly control: FlowRunControlService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public handle(event: ReplyEvent): void {
    if (event instanceof SessionReplyFailedEvent) {
      this.control
        .replyFailed(event.sessionId, event.stepIndex)
        .catch((error: unknown) => {
          this.logger.error("the failed reply of a step could not hold it", {
            sessionId: event.sessionId,
            err: error,
          });
        });
      return;
    }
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
